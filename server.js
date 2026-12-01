const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const root = __dirname;
const dataFile = path.join(root, 'data', 'flowguard.json');
const port = Number(process.env.PORT || 3000);
let data = { reports: [], inspections: [] };

async function saveData() {
  await fs.mkdir(path.dirname(dataFile), { recursive: true });
  const temporaryFile = `${dataFile}.tmp`;
  await fs.writeFile(temporaryFile, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(temporaryFile, dataFile);
}

async function readJson(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1_000_000) throw new Error('Request body is too large.');
  }
  try { return JSON.parse(body || '{}'); } catch { throw new Error('Request body must be valid JSON.'); }
}

function send(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function handleApi(req, res, url) {
  try {
    if (req.method === 'GET' && url.pathname === '/api/reports') return send(res, 200, data.reports.slice().reverse());
    if (req.method === 'POST' && url.pathname === '/api/reports') {
      const body = await readJson(req);
      const location = String(body.location || '').trim();
      const waterway = String(body.waterway || '').trim();
      const litter = String(body.litter || '').trim();
      const severity = Number(body.severity);
      if (!location || location.length > 180 || !waterway || !litter || ![2, 3, 4].includes(severity)) return send(res, 400, { error: 'Please provide a location, waterway, litter type, and valid severity.' });
      const report = { _id: crypto.randomUUID(), location, waterway, litter, severity, notes: String(body.notes || '').slice(0, 1000), status: 'Reported', source: 'community', createdAt: new Date().toISOString() };
      data.reports.push(report);
      await saveData();
      return send(res, 201, report);
    }
    if (req.method === 'GET' && url.pathname === '/api/inspections') return send(res, 200, data.inspections.slice().reverse());
    if (req.method === 'POST' && url.pathname === '/api/inspections') {
      const body = await readJson(req);
      const location = String(body.location || '').trim();
      if (!location || location.length > 180) return send(res, 400, { error: 'A valid inspection location is required.' });
      const inspection = { _id: crypto.randomUUID(), location, flightStatus: 'Completed', result: 'Needs review', finding: 'Possible plastic waste', confidence: 82, simulated: true, createdAt: new Date().toISOString() };
      data.inspections.push(inspection);
      await saveData();
      return send(res, 201, inspection);
    }
    const reviewMatch = url.pathname.match(/^\/api\/inspections\/([\w-]+)\/review$/);
    if (req.method === 'PATCH' && reviewMatch) {
      const body = await readJson(req);
      if (typeof body.wasteFound !== 'boolean') return send(res, 400, { error: 'Review must say whether waste was found.' });
      const inspection = data.inspections.find(item => item._id === reviewMatch[1]);
      if (!inspection) return send(res, 404, { error: 'Inspection not found.' });
      inspection.result = body.wasteFound ? 'Waste confirmed' : 'Area clear';
      inspection.reviewedAt = new Date().toISOString();
      inspection.reviewerDecision = body.wasteFound ? 'waste_found' : 'clear';
      if (body.wasteFound && !data.reports.some(report => report.inspectionId === inspection._id)) {
        data.reports.push({ _id: crypto.randomUUID(), location: inspection.location, waterway: 'Drone inspection', litter: 'Possible plastic waste', severity: 4, status: 'Assigned', source: 'drone_review', inspectionId: inspection._id, createdAt: new Date().toISOString() });
      }
      await saveData();
      return send(res, 200, inspection);
    }
    return send(res, 404, { error: 'API route not found.' });
  } catch (error) {
    console.error('API request failed:', error.message);
    return send(res, 500, { error: 'Could not save the change. Please try again.' });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
  let requested;
  try { requested = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end('Bad request'); }
  const file = requested === '/' ? 'index.html' : requested.replace(/^\/+/, '');
  const resolved = path.resolve(root, file);
  if (!resolved.startsWith(root + path.sep) && resolved !== path.join(root, 'index.html')) { res.writeHead(403); return res.end('Forbidden'); }
  try {
    const content = await fs.readFile(resolved);
    const type = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' }[path.extname(resolved)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type });
    res.end(content);
  } catch { res.writeHead(404); res.end('Not found'); }
});

async function start() {
  try {
    const saved = JSON.parse(await fs.readFile(dataFile, 'utf8'));
    data = { reports: Array.isArray(saved.reports) ? saved.reports : [], inspections: Array.isArray(saved.inspections) ? saved.inspections : [] };
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error('Could not read saved app data:', error.message);
      process.exitCode = 1;
      return;
    }
  }
  let candidatePort = port;
  const listen = () => {
    const onError = error => {
      server.removeListener('error', onError);
      if (error.code === 'EADDRINUSE' && candidatePort < port + 10) {
        candidatePort++;
        return listen();
      }
      console.error(`Could not start the server: ${error.message}`);
      process.exitCode = 1;
    };
    server.once('error', onError);
    server.listen(candidatePort, () => console.log(`FlowGuard AI running at http://localhost:${candidatePort} (local file storage)`));
  };
  listen();
}

start();
