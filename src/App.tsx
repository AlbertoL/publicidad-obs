import { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Pause, Square, Trash2, Copy, Check, ChevronUp, ChevronDown, Eye, EyeOff, Radio } from 'lucide-react';

type Ad = { id: string; title: string; file: string; nw: number; nh: number; x: number; y: number; width: number; height: number; enabled?: boolean; duration?: number; missing?: boolean };
type Run = { status: 'STOPPED' | 'PLAYING' | 'PAUSED' | 'MANUAL'; phase: 'SHOWING' | 'WAITING'; idx: number; endsAt: number; remaining: number };
const W = 1920, H = 1080, VER = 3; // VER debe coincidir con el servidor
declare const __BUILD__: string;
const isOverlay = new URLSearchParams(location.search).get('view') === 'overlay';
const store = {
  get: () => { try { return localStorage.getItem('obs-ads-token') || ''; } catch { return ''; } },
  set: (v: string) => { try { localStorage.setItem('obs-ads-token', v); } catch {} }
};
const clamp = (a: Ad): Ad => {
  const width = Math.round(Math.min(W, Math.max(30, a.width))), height = Math.round(Math.min(H, Math.max(30, a.height)));
  return { ...a, width, height, x: Math.round(Math.min(W - width, Math.max(0, a.x))), y: Math.round(Math.min(H - height, Math.max(0, a.y))) };
};

// WebSocket con reconexión automática (OBS puede abrir el overlay antes que la red)
function useSocket(token: string, onMsg: (m: any) => void) {
  const ws = useRef<WebSocket | null>(null), cb = useRef(onMsg);
  cb.current = onMsg;
  const [online, setOnline] = useState(false);
  useEffect(() => {
    let stop = false, t: any, tries = 0;
    const connect = () => {
      clearTimeout(t);
      const s = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?token=${encodeURIComponent(token)}`);
      ws.current = s;
      s.onopen = () => { tries = 0; setOnline(true); };
      s.onmessage = (e) => cb.current(JSON.parse(e.data));
      s.onclose = () => {
        setOnline(false);
        if (!stop) t = setTimeout(connect, Math.min(5000, 1000 * 2 ** tries++) + Math.random() * 300); // 1s, 2s, 4s, 5s... máx. 5s en vivo
      };
    };
    const wake = () => { if (!stop && (!ws.current || ws.current.readyState > 1)) { tries = 0; connect(); } }; // vuelve internet: reconecta ya
    window.addEventListener('online', wake);
    connect();
    return () => { stop = true; clearTimeout(t); window.removeEventListener('online', wake); ws.current?.close(); };
  }, [token]);
  const send = useCallback((m: any) => { if (ws.current?.readyState === 1) ws.current.send(JSON.stringify(m)); }, []);
  return { send, online };
}

// Efectos de entrada/salida. 'hide' = estado oculto, 'show' = estado visible; la transición hace la animación.
type Fx = { label: string; hide: (a: Ad) => React.CSSProperties; show: React.CSSProperties; enter: string; exit: string };
const FX: Record<string, Fx> = {
  fade: { label: 'Fundido (por defecto)', hide: () => ({ opacity: 0, transform: 'scale(0.97)' }), show: { opacity: 1, transform: 'none' },
    enter: 'opacity .4s ease-in-out, transform .4s cubic-bezier(.16,1,.3,1)', exit: 'opacity .4s ease-in-out, transform .4s cubic-bezier(.16,1,.3,1)' },
  slide: { label: 'Deslizar desde abajo', hide: (a) => ({ opacity: 1, transform: `translateY(${H - a.y + 20}px)` }), show: { opacity: 1, transform: 'none' },
    enter: 'transform .7s cubic-bezier(.16,1,.3,1)', exit: 'transform .45s cubic-bezier(.7,0,.84,0)' },
  expand: { label: 'Expandir desde una línea', hide: () => ({ opacity: 0, clipPath: 'inset(48% 0 48% 0)' }), show: { opacity: 1, clipPath: 'inset(0 0 0 0)' },
    enter: 'clip-path .7s cubic-bezier(.16,1,.3,1), opacity .15s linear', exit: 'clip-path .4s cubic-bezier(.7,0,.84,0), opacity .3s linear .1s' },
  wipe: { label: 'Cortina (izquierda a derecha)', hide: () => ({ opacity: 1, clipPath: 'inset(0 100% 0 0)' }), show: { opacity: 1, clipPath: 'inset(0 0 0 0)' },
    enter: 'clip-path .8s cubic-bezier(.65,0,.35,1)', exit: 'clip-path .6s cubic-bezier(.65,0,.35,1)' },
  pop: { label: 'Rebote (pop)', hide: () => ({ opacity: 0, transform: 'scale(0.6)' }), show: { opacity: 1, transform: 'scale(1)' },
    enter: 'transform .6s cubic-bezier(.34,1.56,.64,1), opacity .2s linear', exit: 'transform .3s ease-in, opacity .3s ease-in' }
};
const FX_OPTIONS = Object.entries(FX).map(([k, v]) => [k, v.label] as const);

function Overlay() {
  const [ad, setAd] = useState<Ad | null>(null), [vis, setVis] = useState(false), [fxName, setFxName] = useState('fade');
  const cur = useRef<string | null>(null), imgs = useRef(new Map<string, Promise<boolean>>());
  useEffect(() => {
    const s = document.createElement('style');
    s.textContent = 'html,body,#root{background:transparent!important;margin:0!important;padding:0!important;width:1920px!important;height:1080px!important;overflow:hidden!important}';
    document.head.appendChild(s);
    return () => s.remove();
  }, []);
  const load = (file: string, tries = 0): Promise<boolean> => new Promise((res) => {
    const im = new Image();
    im.onload = () => res(true);
    im.onerror = () => (tries < 3 ? setTimeout(() => load(file, tries + 1).then(res), 1500) : res(false));
    im.src = `/uploads/${file}`;
  });
  const ready = (file: string) => {
    let p = imgs.current.get(file);
    if (!p) { p = load(file); imgs.current.set(file, p); p.then((ok) => { if (!ok) setTimeout(() => imgs.current.delete(file), 30000); }); }
    return p;
  };
  useSocket('', (m) => {
    if (m.type !== 'overlay') return;
    (m.files || []).forEach((f: string) => ready(f)); // precarga todas las imágenes
    if (!m.ad) { cur.current = null; setVis(false); return; }
    if (cur.current === m.ad.id) { setAd(m.ad); return; } // misma publicidad: solo actualiza posición, sin reanimar
    const id = m.ad.id; cur.current = id; setFxName(m.effect); setAd(m.ad); setVis(false);
    // la animación empieza solo cuando la imagen está cargada: nunca se ve un recuadro vacío ni una imagen rota
    ready(m.ad.file).then((ok) => { if (ok && cur.current === id) requestAnimationFrame(() => requestAnimationFrame(() => setVis(true))); });
  });
  const fx = FX[fxName] || FX.fade;
  return (
    <div style={{ position: 'fixed', inset: 0, width: W, height: H, overflow: 'hidden' }}>
      {ad && (
        <img key={ad.id} src={`/uploads/${ad.file}`} alt="" draggable={false} style={{
          position: 'absolute', left: ad.x, top: ad.y, width: ad.width, height: ad.height, objectFit: 'fill',
          willChange: 'transform, opacity, clip-path', ...(vis ? fx.show : fx.hide(ad)), transition: vis ? fx.enter : fx.exit
        }} />
      )}
    </div>
  );
}

// Lienzo base real de 1920x1080 reducido con transform: scale() → coordenadas 1:1
function Editor({ ad, send }: { ad: Ad; send: (m: any) => void }) {
  const box = useRef<HTMLDivElement>(null), drag = useRef<any>(null), last = useRef(0);
  const [k, setK] = useState(0.5), [d, setD] = useState<Ad>(ad), [lock, setLock] = useState(true);
  useEffect(() => { if (!drag.current) setD(ad); }, [ad]);
  useEffect(() => {
    const ro = new ResizeObserver(() => box.current && setK(box.current.clientWidth / W));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  const push = (n: Ad, commit = false) => {
    setD(n);
    const t = performance.now();
    if (commit || t - last.current > 40) { last.current = t; send({ type: 'layout', id: n.id, x: n.x, y: n.y, width: n.width, height: n.height, commit }); }
  };
  const down = (mode: string) => (e: React.PointerEvent) => {
    e.stopPropagation(); e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { mode, cx: e.clientX, cy: e.clientY, o: d };
  };
  const move = (e: React.PointerEvent) => {
    const g = drag.current; if (!g) return;
    const dx = (e.clientX - g.cx) / k, dy = (e.clientY - g.cy) / k, { o, mode } = g;
    const n = { ...o };
    if (mode === 'move') { n.x += dx; n.y += dy; }
    else {
      if (mode.includes('e')) n.width += dx;
      if (mode.includes('s')) n.height += dy;
      if (mode.includes('w')) n.width -= dx;
      if (mode.includes('n')) n.height -= dy;
      if (lock !== e.shiftKey) { // mantiene la proporción (Shift la invierte)
        const ratio = o.width / o.height;
        if (Math.abs(dx) / o.width >= Math.abs(dy) / o.height) n.height = n.width / ratio; else n.width = n.height * ratio;
      }
      n.width = Math.max(30, n.width); n.height = Math.max(30, n.height);
      if (mode.includes('w')) n.x = o.x + o.width - n.width;
      if (mode.includes('n')) n.y = o.y + o.height - n.height;
    }
    push(clamp(n));
  };
  const up = () => { if (drag.current) { drag.current = null; push(d, true); } };
  const set = (p: Partial<Ad>) => push(clamp({ ...d, ...p }), true);
  const original = () => {
    const r = Math.min(1, W / d.nw, H / d.nh), width = Math.round(d.nw * r), height = Math.round(d.nh * r);
    set({ width, height, x: (W - width) / 2, y: (H - height) / 2 });
  };
  const btn = 'bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1.5 rounded text-xs cursor-pointer';
  return (
    <div className="flex flex-col gap-3">
      <div ref={box} onPointerMove={move} onPointerUp={up} className="editor-box aspect-video bg-[#0d0f14] border-2 border-slate-700 rounded-lg relative overflow-hidden select-none touch-none">
        <div style={{ width: W, height: H, transform: `scale(${k})`, transformOrigin: 'top left', position: 'absolute', inset: 0 }}>
          <div className="absolute inset-0 opacity-20 pointer-events-none" style={{ backgroundImage: 'linear-gradient(rgba(148,163,184,.3) 2px,transparent 2px),linear-gradient(90deg,rgba(148,163,184,.3) 2px,transparent 2px)', backgroundSize: '120px 120px' }} />
          <div className="absolute top-0 bottom-0 w-[2px] bg-blue-500/40 pointer-events-none" style={{ left: 959 }} />
          <div className="absolute left-0 right-0 h-[2px] bg-blue-500/40 pointer-events-none" style={{ top: 539 }} />
          <div onPointerDown={down('move')} className="absolute border-[3px] border-red-500 cursor-move touch-none" style={{ left: d.x, top: d.y, width: d.width, height: d.height }}>
            <img src={`/uploads/${d.file}`} alt={d.title} draggable={false} className="w-full h-full object-fill pointer-events-none block" />
            <div className="absolute left-0 bg-red-600 text-xs font-mono px-2 py-1 rounded whitespace-nowrap pointer-events-none" style={{ bottom: '100%', transform: `scale(${1 / k})`, transformOrigin: 'bottom left' }}>
              {d.title} • {d.width}×{d.height} (X:{d.x}, Y:{d.y})
            </div>
            {['nw', 'ne', 'sw', 'se'].map((m) => (
              <div key={m} onPointerDown={down(m)} className="absolute bg-red-500 border-2 border-white rounded-full touch-none"
                style={{ width: 16, height: 16, cursor: `${m}-resize`, transform: `scale(${1 / k})`,
                  left: m.includes('w') ? -10 : 'auto', right: m.includes('e') ? -10 : 'auto',
                  top: m.includes('n') ? -10 : 'auto', bottom: m.includes('s') ? -10 : 'auto' }} />
            ))}
          </div>
        </div>
      </div>
      <div className="bg-[#14171f] border border-slate-800 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(['x', 'y', 'width', 'height'] as const).map((f) => (
            <label key={f} className="flex items-center gap-1.5 bg-[#1d212b] px-2 py-1 rounded border border-slate-700 text-[11px] text-slate-400 uppercase">
              {f === 'width' ? 'Ancho' : f === 'height' ? 'Alto' : f}
              <input type="number" value={d[f]} onChange={(e) => !Number.isNaN(+e.target.value) && set({ [f]: +e.target.value })} className="w-16 bg-transparent text-xs font-mono text-white outline-none text-right" />
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <label title="Shift mientras arrastras la invierte" className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none px-1"><input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} />Mantener proporción</label>
          <button className={btn} onClick={() => set({ x: (W - d.width) / 2 })}>Centrar H</button>
          <button className={btn} onClick={() => set({ y: (H - d.height) / 2 })}>Centrar V</button>
          <button className={btn} onClick={() => set({ x: (W - d.width) / 2, y: H - d.height - 24 })}>Banner abajo</button>
          <button className={btn} onClick={original}>Tamaño original</button>
        </div>
      </div>
    </div>
  );
}

// Solo reduce imágenes enormes (> 1920x1080 o > 3 MB). Conserva formato y transparencia; no toca GIF ni imágenes ya livianas.
async function optimize(file: File): Promise<{ blob: Blob; w: number; h: number; note?: string }> {
  const bmp = await createImageBitmap(file);
  const w = bmp.width, h = bmp.height, keep = { blob: file as Blob, w, h };
  if (file.type === 'image/gif' || (file.size <= 3e6 && w <= W && h <= H)) { bmp.close(); return keep; }
  const sc = Math.min(1, W / w, H / h), cw = Math.round(w * sc), ch = Math.round(h * sc);
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  c.getContext('2d')!.drawImage(bmp, 0, 0, cw, ch); bmp.close();
  const blob: Blob | null = await new Promise((r) => c.toBlob(r, file.type, 0.9));
  if (!blob || blob.type !== file.type || blob.size >= file.size) return keep;
  return { blob, w: cw, h: ch, note: `optimizada ${(file.size / 1e6).toFixed(1)} MB → ${(blob.size / 1e6).toFixed(1)} MB` };
}

function Panel() {
  const [token, setToken] = useState(store.get), [draft, setDraft] = useState('');
  const [ads, setAds] = useState<Ad[]>([]), [cfg, setCfg] = useState<{ onAir: number; wait: number; effect?: string }>({ onAir: 15, wait: 5, effect: 'fade' });
  const [run, setRun] = useState<Run>({ status: 'STOPPED', phase: 'SHOWING', idx: 0, endsAt: 0, remaining: 0 });
  const [offset, setOffset] = useState(0), [, tick] = useState(0), [stale, setStale] = useState(false);
  const [pending, setPending] = useState<string | null>(null), [copied, setCopied] = useState(false), [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  const { send, online } = useSocket(token, (m) => {
    if (m.type === 'denied') { store.set(''); setToken(''); }
    if (m.type === 'state') { setAds(m.ads); setCfg(m.cfg); setRun(m.run); setOffset(m.now - Date.now()); setStale(m.ver !== VER); }
  });
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 100); return () => clearInterval(t); }, []);

  const [editId, setEditId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; type: 'error' | 'success' } | null>(null);
  const toastT = useRef<any>(null), seen = useRef(false), lost = useRef(false);
  const showToast = (msg: string, type: 'error' | 'success' = 'success') => { clearTimeout(toastT.current); setToast({ msg, type }); toastT.current = setTimeout(() => setToast(null), 3500); };
  useEffect(() => {
    if (online) { if (lost.current) showToast('Conexión restablecida'); lost.current = false; seen.current = true; }
    else if (seen.current) { lost.current = true; showToast('Conexión perdida. Reintentando…', 'error'); }
  }, [online]);

  if (!token) {
    return (
      <div className="min-h-screen bg-[#16181f] text-slate-200 flex items-center justify-center p-4">
        <form onSubmit={(e) => { e.preventDefault(); store.set(draft); setToken(draft); }} className="bg-[#222630] p-6 rounded-xl border border-slate-700 flex flex-col gap-3 w-full max-w-sm">
          <h1 className="font-bold">Control de Publicidad OBS</h1>
          <input type="password" autoFocus placeholder="Clave de acceso (TOKEN)" value={draft} onChange={(e) => setDraft(e.target.value)} className="bg-[#14171d] border border-slate-700 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500" />
          <button className="bg-blue-600 hover:bg-blue-500 rounded-lg py-2 font-semibold text-sm cursor-pointer">Entrar</button>
        </form>
      </div>
    );
  }

  const api = (path: string, init: RequestInit) => fetch(path, { ...init, headers: { ...(init.headers as any), 'x-token': token } });
  const upload = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(form.current!), file = f.get('file') as File, title = String(f.get('title')).trim();
    if (!file?.size || !title) return;
    setBusy(true);
    try {
      const { blob, w, h, note } = await optimize(file);
      const r = await api(`/api/ads?title=${encodeURIComponent(title)}&nw=${w}&nh=${h}`, { method: 'POST', headers: { 'Content-Type': blob.type || file.type }, body: blob });
      if (!r.ok) showToast((await r.text()) || `Error ${r.status}`, 'error');
      else { const ad = await r.json(); setEditId(ad.id); form.current!.reset(); showToast(`Publicidad guardada${note ? ` (${note})` : ''}`); }
    } catch { showToast('No se pudo subir la imagen', 'error'); }
    setBusy(false);
  };
  const remove = async (id: string) => { setPending(null); await api(`/api/ads/${id}`, { method: 'DELETE' }); };

  const now = Date.now() + offset;
  const left = run.status === 'PLAYING' ? Math.max(0, run.endsAt - now) : run.status === 'PAUSED' ? run.remaining : 0;
  const onAirAd = ads[run.idx];
  const total = (run.phase === 'SHOWING' ? onAirAd?.duration || cfg.onAir : cfg.wait) * 1000;
  const pct = (run.status === 'PLAYING' || run.status === 'PAUSED') && total ? (left / total) * 100 : 0;
  const cur = ads.find((a) => a.id === editId) || onAirAd || ads[0];
  const canPlay = ads.some((a) => a.enabled !== false) && run.status !== 'PLAYING';
  const curIdx = ads.findIndex((a) => a.id === cur?.id);
  const playLabel = run.status === 'PAUSED' && curIdx === run.idx ? 'CONTINUAR (SIGUIENTE)'
    : (run.status === 'STOPPED' ? curIdx > 0 : curIdx !== run.idx) ? `PLAY DESDE #${curIdx + 1}` : 'PLAY';
  const overlayUrl = `${location.origin}${location.pathname}?view=overlay`;
  const tbtn = (on: boolean, c: string) => `flex items-center gap-2 px-6 py-2.5 rounded-lg font-bold text-sm ${on ? c + ' text-white cursor-pointer' : 'bg-slate-800 text-slate-500 cursor-not-allowed'}`;
  const inp = 'w-full bg-[#14171d] border border-slate-700 rounded-lg py-1.5 px-2 text-sm outline-none focus:border-blue-500';

  return (
    <div className="min-h-screen lg:h-screen w-full bg-[#16181f] text-slate-200 flex flex-col overflow-y-auto lg:overflow-hidden">
      {stale && <div className="bg-red-700 text-white text-xs font-semibold px-4 py-2 text-center">El panel y el servidor son de versiones distintas. Ejecuta «npm run build», reinicia el servidor y presiona Ctrl + F5.</div>}
      <header className="bg-[#101217] border-b border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-bold flex items-center gap-2">
          Control de Publicidad OBS
          <span className="text-[10px] font-normal text-slate-500" title="Versión y hora de compilación de este panel">v{VER} · {__BUILD__}</span>
          <span className={`text-[11px] px-2 py-0.5 rounded-full border ${online ? 'text-emerald-400 border-emerald-700' : 'text-red-400 border-red-700'}`}>{online ? 'Conectado' : 'Reconectando…'}</span>
        </h1>
        <div className="flex items-center gap-2 bg-[#1b1e26] border border-slate-700 rounded-lg px-3 py-1.5 text-xs">
          <span className="text-slate-400">URL fuente OBS:</span>
          <input readOnly value={overlayUrl} onClick={(e) => e.currentTarget.select()} className="bg-transparent text-blue-400 font-mono w-48 sm:w-72 outline-none" />
          <button onClick={() => { navigator.clipboard?.writeText(overlayUrl); setCopied(true); setTimeout(() => setCopied(false), 2000); }} className="bg-slate-700 hover:bg-slate-600 px-2 py-1 rounded flex items-center gap-1 cursor-pointer">
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}{copied ? 'Copiado' : 'Copiar'}
          </button>
        </div>
      </header>
      <main className="flex-1 flex flex-col lg:flex-row lg:overflow-hidden">
        <aside className="w-full lg:w-[400px] shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-[#1a1d24] p-4 flex flex-col gap-4 lg:overflow-y-auto">
          <form ref={form} onSubmit={upload} className="bg-[#222630] p-4 rounded-xl border border-slate-700/80 flex flex-col gap-2.5">
            <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">Registrar nueva publicidad</span>
            <input name="title" required placeholder="Nombre (Ej: Mi auspiciador)" className={inp} />
            <input name="file" required type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="text-xs text-slate-400 file:mr-2 file:py-1 file:px-2.5 file:rounded file:border-0 file:bg-blue-600 file:text-white" />
            <button disabled={busy} className="py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-lg font-semibold text-sm cursor-pointer">{busy ? 'Subiendo…' : 'Guardar publicidad'}</button>
          </form>
          <div className="bg-[#222630] p-3.5 rounded-xl border border-slate-700/80 grid grid-cols-2 gap-3">
            <label className="text-[11px] text-slate-400">Al aire (s)
              <input type="number" min={1} value={cfg.onAir} onChange={(e) => send({ type: 'cfg', ...cfg, onAir: +e.target.value })} className={inp + ' font-mono text-center mt-1'} /></label>
            <label className="text-[11px] text-slate-400">Espera (s)
              <input type="number" min={0} value={cfg.wait} onChange={(e) => send({ type: 'cfg', ...cfg, wait: +e.target.value })} className={inp + ' font-mono text-center mt-1'} /></label>
            <label className="col-span-2 text-[11px] text-slate-400">Efecto de entrada (se aplica al siguiente banner)
              <select value={cfg.effect || 'fade'} onChange={(e) => send({ type: 'cfg', ...cfg, effect: e.target.value })} style={{ colorScheme: 'dark' }} className={inp + ' mt-1 cursor-pointer'}>
                {FX_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select></label>
          </div>
          <div className="bg-[#222630] p-3.5 rounded-xl border border-slate-700/80 flex flex-col gap-2 min-h-[200px]">
            <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">Publicidades ({ads.length})</span>
            {!ads.length && <p className="text-xs text-slate-500 text-center p-4">Aún no hay publicidades.</p>}
            {ads.map((a, i) => {
              const live = (run.status === 'PLAYING' || run.status === 'MANUAL') && run.phase === 'SHOWING' && i === run.idx, manual = run.status === 'MANUAL' && i === run.idx;
              const ib = 'p-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed';
              return (
                <div key={a.id} onClick={() => setEditId(a.id)} className={`p-2.5 rounded-lg border flex flex-col gap-2 cursor-pointer ${cur?.id === a.id ? 'bg-blue-600/20 border-blue-500' : 'bg-[#16181f] border-slate-800 hover:border-slate-600'} ${a.enabled === false ? 'opacity-60' : ''}`}>
                  <div className="flex items-center gap-3">
                    <img src={`/uploads/${a.file}`} alt="" className="w-14 h-11 object-contain bg-black/70 rounded border border-slate-700 p-1" />
                    <div className="flex-1 min-w-0">
                      <p className="truncate text-sm font-semibold"><span className="text-blue-400 font-mono">#{i + 1}</span> {a.title}
                        {live && <span className="ml-2 text-[10px] bg-red-600 px-1.5 py-0.5 rounded font-bold">AL AIRE</span>}
                        {a.missing && <span className="ml-2 text-[10px] bg-amber-600 px-1.5 py-0.5 rounded font-bold">ARCHIVO NO ENCONTRADO</span>}</p>
                      <p className="text-[11px] text-slate-400 font-mono">{a.width}×{a.height} • X:{a.x}, Y:{a.y}</p>
                    </div>
                    <button onClick={(e) => { e.stopPropagation(); pending === a.id ? remove(a.id) : setPending(a.id); }} onBlur={() => setPending(null)} className="bg-red-600 hover:bg-red-500 px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer">
                      <Trash2 className="w-3.5 h-3.5" />{pending === a.id ? '¿Seguro?' : 'Eliminar'}
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <button className={ib} disabled={i === 0} title="Subir en el orden" onClick={() => send({ type: 'move', id: a.id, dir: -1 })}><ChevronUp className="w-3.5 h-3.5" /></button>
                    <button className={ib} disabled={i === ads.length - 1} title="Bajar en el orden" onClick={() => send({ type: 'move', id: a.id, dir: 1 })}><ChevronDown className="w-3.5 h-3.5" /></button>
                    <button className={ib} title={a.enabled === false ? 'Desactivada: no sale en el ciclo. Clic para activar' : 'Activa en el ciclo. Clic para desactivar'} onClick={() => send({ type: 'toggle', id: a.id })}>
                      {a.enabled === false ? <EyeOff className="w-3.5 h-3.5 text-slate-400" /> : <Eye className="w-3.5 h-3.5 text-emerald-400" />}</button>
                    <label className="flex items-center gap-1 text-[11px] text-slate-400 ml-1" title="Segundos al aire para esta publicidad (vacío = tiempo general)">Seg.
                      <input key={`${a.id}:${a.duration || 0}`} type="number" min={0} max={600} defaultValue={a.duration || ''} placeholder={String(cfg.onAir)}
                        onBlur={(e) => send({ type: 'duration', id: a.id, seconds: +e.target.value })} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                        className="w-14 bg-[#14171d] border border-slate-700 rounded px-1.5 py-1 text-xs font-mono text-center outline-none focus:border-blue-500" /></label>
                    <button title={manual ? 'Ocultar ahora' : 'Sacar al aire ahora (detiene el ciclo)'} onClick={() => send(manual ? { type: 'stop' } : { type: 'show', id: a.id })}
                      className={`ml-auto px-2.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer ${manual ? 'bg-slate-600 hover:bg-slate-500' : 'bg-emerald-700 hover:bg-emerald-600'}`}>
                      <Radio className="w-3.5 h-3.5" />{manual ? 'Ocultar' : 'Al aire'}</button>
                  </div>
                </div>
              );
            })}
            {ads.length > 0 && <p className="text-[11px] text-slate-500">Clic = seleccionar para editar (no cambia lo que está al aire). «Al aire» muestra esa publicidad ahora y sirve para probar el efecto.</p>}
          </div>
        </aside>
        <section className="flex-1 min-w-0 p-4 flex flex-col gap-4 bg-[#13151b] lg:overflow-y-auto">
          <div className="bg-[#1b1e26] rounded-xl border border-slate-800 p-4 min-h-[250px] shrink-0">
            {cur ? <Editor key={cur.id} ad={cur} send={send} /> : <p className="text-sm text-slate-500 text-center py-16">Registra una publicidad para posicionarla en el lienzo.</p>}
          </div>
          <div className="bg-[#1b1e26] rounded-xl p-4 border border-slate-800 flex flex-col gap-3 mt-auto">
            <div className="flex flex-wrap justify-between items-center gap-2 bg-[#12141a] px-4 py-2.5 rounded-lg border border-slate-800">
              <span className={`text-sm font-bold ${run.status === 'PLAYING' ? (run.phase === 'SHOWING' ? 'text-red-400' : 'text-amber-400') : run.status === 'PAUSED' ? 'text-yellow-400' : run.status === 'MANUAL' ? 'text-red-400' : 'text-slate-400'}`}>
                {run.status === 'PLAYING' ? (run.phase === 'SHOWING' ? `AL AIRE: "${onAirAd?.title ?? ''}"` : 'EN ESPERA PARA LA SIGUIENTE') : run.status === 'PAUSED' ? `EN PAUSA EN #${run.idx + 1}` : run.status === 'MANUAL' ? `MANUAL: "${onAirAd?.title ?? ''}"` : 'DETENIDO'}
              </span>
              <span className="font-mono font-bold bg-[#1b1e26] px-3 py-0.5 rounded border border-slate-700">{run.status === 'MANUAL' ? '—' : `${(left / 1000).toFixed(1)}s`}</span>
            </div>
            <div className="h-2.5 bg-[#12141a] rounded-full overflow-hidden border border-slate-800">
              <div className={`h-full ${run.phase === 'SHOWING' ? 'bg-red-500' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} />
            </div>
            <div className="flex flex-wrap justify-center gap-4">
              <button disabled={!canPlay} onClick={() => { send({ type: 'play', id: cur?.id }); setEditId(null); }} className={tbtn(canPlay, 'bg-emerald-600 hover:bg-emerald-500')}><Play className="w-4 h-4 fill-current" />{playLabel}</button>
              <button disabled={run.status !== 'PLAYING'} onClick={() => send({ type: 'pause' })} className={tbtn(run.status === 'PLAYING', 'bg-amber-600 hover:bg-amber-500')}><Pause className="w-4 h-4 fill-current" />PAUSA</button>
              <button disabled={run.status === 'STOPPED'} onClick={() => send({ type: 'stop' })} className={tbtn(run.status !== 'STOPPED', 'bg-red-600 hover:bg-red-500')}><Square className="w-4 h-4 fill-current" />DETENER</button>
            </div>
          </div>
        </section>
      </main>
      {toast && <div role="status" className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg shadow-lg text-white text-sm font-semibold ${toast.type === 'error' ? 'bg-red-600' : 'bg-emerald-600'}`}>{toast.msg}</div>}
    </div>
  );
}

export default function App() { return isOverlay ? <Overlay /> : <Panel />; }
