// Pruebas de integración del servidor: levantan server.js real en un puerto libre con datos temporales.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let nextPort = 3400 + Math.floor(Math.random() * 400);
const dirs = [];
const newDir = () => { const d = mkdtempSync(join(tmpdir(), 'obs-ads-')); dirs.push(d); return d; };

function startServer(dir) {
  const port = nextPort++;
  const proc = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, TOKEN: 'test', PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'pipe']
  });
  let out = '';
  proc.stdout.on('data', (d) => (out += d)); proc.stderr.on('data', (d) => (out += d));
  const ready = new Promise((res, rej) => {
    const t = setInterval(() => out.includes('escuchando') && (clearInterval(t), res()), 50);
    setTimeout(() => { clearInterval(t); rej(new Error('El servidor no inició: ' + out)); }, 8000);
  });
  return { proc, port, dir, base: `http://127.0.0.1:${port}`, ready };
}
const stop = (s) => new Promise((res) => { s.proc.once('exit', res); s.proc.kill('SIGINT'); });

function client(s, token = '') {
  const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws?token=${token}`);
  const msgs = [];
  ws.on('message', (d) => msgs.push(JSON.parse(d)));
  const last = (type) => [...msgs].reverse().find((m) => m.type === type);
  const until = async (fn, ms = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await sleep(25); }
    throw new Error('Tiempo agotado esperando una condición');
  };
  return { ws, msgs, last, until, send: (m) => ws.send(JSON.stringify(m)), open: new Promise((r) => ws.on('open', r)), close: () => ws.close() };
}
const upload = (s, title) =>
  fetch(`${s.base}/api/ads?title=${title}&nw=100&nh=50`, { method: 'POST', headers: { 'x-token': 'test', 'Content-Type': 'image/png' }, body: PNG }).then((r) => r.json());

let srv, admin, overlay, A, B, C;
before(async () => {
  srv = startServer(newDir()); await srv.ready;
  admin = client(srv, 'test'); overlay = client(srv); await Promise.all([admin.open, overlay.open]);
});
after(async () => { admin.close(); overlay.close(); await stop(srv); dirs.forEach((d) => rmSync(d, { recursive: true, force: true })); });

const onAir = () => overlay.last('overlay')?.ad?.title ?? null;
const titles = () => admin.last('state').ads.map((a) => a.title).join('');

test('rechaza subidas sin token y formatos no soportados', async () => {
  assert.equal((await fetch(`${srv.base}/api/ads?title=x`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG })).status, 401);
  assert.equal((await fetch(`${srv.base}/api/ads?title=x`, { method: 'POST', headers: { 'x-token': 'test', 'Content-Type': 'text/plain' }, body: 'hola' })).status, 400);
});

test('un token incorrecto recibe "denied"', async () => {
  const bad = client(srv, 'otra'); await bad.open;
  await bad.until(() => bad.last('denied')); bad.close();
});

test('sube publicidades y las centra dentro del lienzo 1920x1080', async () => {
  [A, B, C] = [await upload(srv, 'A'), await upload(srv, 'B'), await upload(srv, 'C')];
  await admin.until(() => admin.last('state')?.ads.length === 3);
  assert.equal(titles(), 'ABC');
  assert.deepEqual([A.x, A.y, A.width, A.height], [910, 515, 100, 50]);
  assert.equal(admin.last('state').ver, 3);
});

test('PLAY muestra la primera, PAUSA la saca del aire y PLAY sigue con la siguiente', async () => {
  admin.send({ type: 'cfg', onAir: 30, wait: 5, effect: 'slide' });
  admin.send({ type: 'play' });
  await admin.until(() => onAir() === 'A');
  assert.equal(overlay.last('overlay').effect, 'slide');
  admin.send({ type: 'pause' });
  await admin.until(() => onAir() === null && admin.last('state').run.status === 'PAUSED');
  admin.send({ type: 'play' });
  await admin.until(() => onAir() === 'B');
  admin.send({ type: 'stop' });
  await admin.until(() => onAir() === null);
});

test('PLAY puede partir desde una publicidad elegida', async () => {
  admin.send({ type: 'play', id: C.id });
  await admin.until(() => onAir() === 'C');
  admin.send({ type: 'stop' });
  await admin.until(() => onAir() === null);
});

test('"Al aire" muestra una publicidad sin ciclo y DETENER la oculta', async () => {
  admin.send({ type: 'show', id: B.id });
  await admin.until(() => onAir() === 'B' && admin.last('state').run.status === 'MANUAL');
  admin.send({ type: 'stop' });
  await admin.until(() => onAir() === null);
});

test('la posición se limita al lienzo y los valores inválidos se ignoran', async () => {
  admin.send({ type: 'layout', id: C.id, x: 99999, y: -50, width: 5000, height: 1, commit: true });
  const get = () => admin.last('state').ads.find((a) => a.title === 'C');
  await admin.until(() => get().width === 1920);
  assert.deepEqual([get().x, get().y, get().width, get().height], [0, 0, 1920, 30]);
  admin.send({ type: 'layout', id: C.id, x: 'abc', y: 1, width: 10, height: 10 });
  await sleep(150);
  assert.equal(get().width, 1920);
});

test('reordenar, desactivar y duración propia: el ciclo salta las desactivadas', async () => {
  admin.send({ type: 'move', id: B.id, dir: -1 });
  await admin.until(() => titles() === 'BAC');
  admin.send({ type: 'toggle', id: A.id });
  admin.send({ type: 'cfg', onAir: 1, wait: 0, effect: 'fade' });
  admin.send({ type: 'duration', id: C.id, seconds: 1 });
  await admin.until(() => admin.last('state').ads.find((a) => a.title === 'A').enabled === false);
  admin.send({ type: 'play' });
  const seen = [];
  for (let i = 0; i < 90; i++) { await sleep(40); const t = onAir(); if (t && seen.at(-1) !== t) seen.push(t); }
  assert.ok(!seen.includes('A'), 'no debe salir la desactivada: ' + seen);
  assert.ok(seen.includes('B') && seen.includes('C'), 'deben alternar B y C: ' + seen);
  admin.send({ type: 'stop' });
});

test('borrar una publicidad la quita del estado y del disco', async () => {
  assert.equal((await fetch(`${srv.base}/api/ads/${C.id}`, { method: 'DELETE', headers: { 'x-token': 'test' } })).status, 204);
  await admin.until(() => admin.last('state').ads.length === 2);
  await sleep(100);
  assert.equal(readdirSync(join(srv.dir, 'uploads')).length, 2);
});

test('los datos persisten al reiniciar el servidor', async () => {
  admin.close(); overlay.close(); await stop(srv);
  srv = startServer(srv.dir); await srv.ready;
  admin = client(srv, 'test'); overlay = client(srv); await Promise.all([admin.open, overlay.open]);
  await admin.until(() => admin.last('state'));
  const st = admin.last('state');
  assert.equal(st.ads.length, 2);
  assert.equal(st.cfg.onAir, 1);
  assert.equal(st.ads.find((a) => a.title === 'A').enabled, false);
});

test('un db.json dañado no se sobrescribe: se guarda una copia', async () => {
  const dir = newDir(); writeFileSync(join(dir, 'db.json'), '{malo');
  const s = startServer(dir); await s.ready; await stop(s);
  assert.ok(readdirSync(dir).some((f) => f.startsWith('db.json.corrupto-')));
});
