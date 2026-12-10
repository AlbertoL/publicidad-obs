import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { WebSocketServer } from 'ws';

// Lee .env si existe (sirve con "npm start", "node server.js" o pm2). Lo que definas en la terminal ($env:TOKEN=...) tiene prioridad.
try {
  for (const l of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {}
const PORT = process.env.PORT || 3000;
const TOKEN = process.env.TOKEN || '';
if (!TOKEN) { console.error('Falta el TOKEN. Crea el archivo .env (copia .env.example) o en PowerShell usa: $env:TOKEN="tu-clave"'); process.exit(1); }
const DATA = process.env.DATA_DIR || './data', UP = path.join(DATA, 'uploads'), DBF = path.join(DATA, 'db.json');
fs.mkdirSync(UP, { recursive: true });

const EFFECTS = ['fade', 'slide', 'expand', 'wipe', 'pop'];
let db = { ads: [], cfg: { onAir: 15, wait: 5, effect: 'fade' } };
if (fs.existsSync(DBF)) {
  try { db = JSON.parse(fs.readFileSync(DBF, 'utf8')); }
  catch { // db.json dañado: se conserva una copia y NO se sobrescribe sin respaldo
    const bak = `${DBF}.corrupto-${Date.now()}`; fs.copyFileSync(DBF, bak);
    console.error(`db.json dañado. Copia guardada en ${bak}`);
  }
}
db.ads = Array.isArray(db.ads) ? db.ads : [];
db.cfg = { onAir: 15, wait: 5, effect: 'fade', ...db.cfg };

// Guardado atómico (archivo temporal + renombrar) y al apagar el servidor
const save = () => { const tmp = DBF + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db)); fs.renameSync(tmp, DBF); };
let pt; const persist = () => { clearTimeout(pt); pt = setTimeout(() => { try { save(); } catch (e) { console.error('No se pudo guardar:', e.message); } }, 300); };
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { clearTimeout(pt); try { save(); } catch {} process.exit(0); });

// Archivos de imagen que faltan en disco
const missing = new Set();
const checkFiles = () => { missing.clear(); db.ads.forEach((a) => fs.existsSync(path.join(UP, a.file)) || missing.add(a.id)); };
checkFiles();
setInterval(() => { const n = missing.size; checkFiles(); if (missing.size !== n) broadcast(); }, 30000);

// ---- Máquina de estados (vive en el servidor) ----
const IDLE = () => ({ status: 'STOPPED', phase: 'SHOWING', idx: 0, endsAt: 0, remaining: 0 });
let run = IDLE(), timer;
const on = (a) => a && a.enabled !== false;
const nextOn = (from) => { const n = db.ads.length; for (let k = 1; k <= n; k++) { const i = (from + k) % n; if (on(db.ads[i])) return i; } return -1; };
const dur = () => (db.ads[run.idx]?.duration || db.cfg.onAir) * 1000;
const arm = (ms) => { clearTimeout(timer); run.endsAt = Date.now() + ms; timer = setTimeout(tick, ms); };
const visible = () => ((run.status === 'PLAYING' || run.status === 'MANUAL') && run.phase === 'SHOWING' ? db.ads[run.idx] || null : null); // en PAUSA no se muestra nada
function tick() {
  if (run.status !== 'PLAYING') return;
  if (run.phase === 'SHOWING') { run.phase = 'WAITING'; arm(db.cfg.wait * 1000); }
  else {
    const i = nextOn(run.idx);
    if (i < 0) { run = IDLE(); return broadcast(); }
    run.idx = i; run.phase = 'SHOWING'; arm(dur());
  }
  broadcast();
}
function act(m) {
  const A = db.ads, find = () => A.find((x) => x.id === m.id);
  switch (m.type) {
    case 'play': {
      if (!A.length || run.status === 'PLAYING') return;
      const want = A.findIndex((x) => x.id === m.id); // publicidad elegida en el panel como punto de partida
      if (want >= 0 && (run.status === 'STOPPED' || want !== run.idx)) { const i = on(A[want]) ? want : nextOn(want); if (i < 0) return; run.idx = i; }
      else if (run.status === 'PAUSED') { const i = nextOn(run.idx); if (i < 0) return; run.idx = i; }
      else if (run.status === 'STOPPED') { const i = on(A[run.idx]) ? run.idx : nextOn(run.idx); if (i < 0) return; run.idx = i; }
      run.status = 'PLAYING'; run.phase = 'SHOWING'; arm(dur()); break; // desde MANUAL continúa con la que está al aire
    }
    case 'pause':
      if (run.status !== 'PLAYING') return;
      run.remaining = Math.max(0, run.endsAt - Date.now()); clearTimeout(timer); run.status = 'PAUSED'; break;
    case 'stop': clearTimeout(timer); run = IDLE(); break;
    case 'show': { // sacar una publicidad al aire ya, sin ciclo; 'stop' la oculta
      const i = A.findIndex((x) => x.id === m.id); if (i < 0) return;
      clearTimeout(timer); run = { status: 'MANUAL', phase: 'SHOWING', idx: i, endsAt: 0, remaining: 0 }; break;
    }
    case 'cfg':
      db.cfg = { onAir: Math.max(1, +m.onAir || 15), wait: Math.max(0, +m.wait || 0), effect: EFFECTS.includes(m.effect) ? m.effect : db.cfg.effect };
      persist(); break;
    case 'layout': {
      const a = find(); if (!a) return;
      const n = (v) => (Number.isFinite(+v) ? Math.round(+v) : null);
      const [w, h, x, y] = [n(m.width), n(m.height), n(m.x), n(m.y)];
      if ([w, h, x, y].includes(null)) return;
      const width = Math.min(1920, Math.max(30, w)), height = Math.min(1080, Math.max(30, h));
      Object.assign(a, { width, height, x: Math.min(1920 - width, Math.max(0, x)), y: Math.min(1080 - height, Math.max(0, y)) });
      if (m.commit) persist(); break;
    }
    case 'move': {
      const i = A.findIndex((x) => x.id === m.id), j = i + (m.dir < 0 ? -1 : 1);
      if (i < 0 || j < 0 || j >= A.length) return;
      const curId = A[run.idx]?.id;
      [A[i], A[j]] = [A[j], A[i]];
      const k = A.findIndex((x) => x.id === curId); if (k >= 0) run.idx = k;
      persist(); break;
    }
    case 'toggle': { const a = find(); if (!a) return; a.enabled = !on(a); persist(); break; }
    case 'duration': { const a = find(); if (!a) return; a.duration = Math.min(600, Math.max(0, Math.round(+m.seconds) || 0)); persist(); break; }
    default: return;
  }
  broadcast();
}

// ---- HTTP + WebSocket ----
const app = express(), server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const VER = 3; // debe coincidir con VER de src/App.tsx
const state = () => ({ type: 'state', ver: VER, ads: db.ads.map((a) => ({ ...a, missing: missing.has(a.id) })), cfg: db.cfg, run, now: Date.now() });
const overlayMsg = () => ({ type: 'overlay', ad: visible(), effect: db.cfg.effect, files: db.ads.map((a) => a.file) });
const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
function broadcast() {
  const s = state(), o = overlayMsg();
  for (const ws of wss.clients) send(ws, ws.admin ? s : o);
}
wss.on('connection', (ws, req) => {
  const t = new URL(req.url, 'http://x').searchParams.get('token');
  if (t) { if (t !== TOKEN) { send(ws, { type: 'denied' }); return ws.close(); } ws.admin = true; }
  ws.dead = false; ws.on('pong', () => (ws.dead = false));
  ws.on('message', (raw) => { if (ws.admin) try { act(JSON.parse(raw)); } catch {} });
  send(ws, ws.admin ? state() : overlayMsg());
});
setInterval(() => wss.clients.forEach((c) => (c.dead ? c.terminate() : ((c.dead = true), c.ping()))), 30000);

const auth = (req, res, next) => (req.headers['x-token'] === TOKEN ? next() : res.sendStatus(401));
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

app.post('/api/ads', auth, express.raw({ type: 'image/*', limit: '25mb' }), (req, res) => {
  const ext = EXT[req.headers['content-type']];
  if (!ext || !req.body?.length) return res.status(400).send('Formato no soportado (png, jpg, webp, gif)');
  const id = crypto.randomUUID(), file = `${id}.${ext}`;
  fs.writeFileSync(path.join(UP, file), req.body);
  const nw = +req.query.nw > 0 ? +req.query.nw : 800, nh = +req.query.nh > 0 ? +req.query.nh : 200;
  const r = Math.min(1, 1920 / nw, 1080 / nh), width = Math.round(nw * r), height = Math.round(nh * r);
  const ad = { id, title: String(req.query.title || 'Sin nombre').slice(0, 80), file, nw, nh, width, height, enabled: true, duration: 0,
    x: Math.round((1920 - width) / 2), y: Math.round((1080 - height) / 2) };
  db.ads.push(ad); persist(); broadcast(); res.json(ad);
});
app.delete('/api/ads/:id', auth, (req, res) => {
  const i = db.ads.findIndex((a) => a.id === req.params.id);
  if (i < 0) return res.sendStatus(404);
  const [ad] = db.ads.splice(i, 1);
  fs.rm(path.join(UP, ad.file), () => {});
  if (!db.ads.length || (i === run.idx && run.status !== 'STOPPED')) { clearTimeout(timer); run = IDLE(); }
  else if (i < run.idx) run.idx--;
  else if (run.idx >= db.ads.length) run.idx = 0;
  checkFiles(); persist(); broadcast(); res.sendStatus(204);
});
app.use('/uploads', express.static(UP, { maxAge: '30d', immutable: true }));
app.use(express.static('dist', { setHeaders: (res, p) => { if (p.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); } }));
const HOST = process.env.HOST || '127.0.0.1'; // 0.0.0.0 solo si quieres entrar desde otros equipos sin proxy
server.listen(PORT, HOST, () => console.log(`OBS Ads escuchando en http://${HOST}:${PORT}`));
