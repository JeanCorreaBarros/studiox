/* StudioX · motor compartido (sesión, formatos, audio, dibujo y exportación) */
const VL = (() => {
  const $ = id => document.getElementById(id);

  /* ---------- sesión ---------- */
  const USER = 'demo', PASS = 'demo', KEY = 'vl_session';
  const login = (u, p) => { if (u.trim().toLowerCase() === USER && p === PASS){ sessionStorage.setItem(KEY, USER); return true; } return false; };
  const user = () => sessionStorage.getItem(KEY);
  const requireLogin = () => { if (!user()) location.replace('index.html'); };
  const logout = () => { sessionStorage.removeItem(KEY); location.href = 'index.html'; };

  /* ---------- formatos de video ---------- */
  const FORMATS = {
    youtube:  { w:1920, h:1080, name:'YouTube · 16:9 (1920×1080)' },
    vertical: { w:1080, h:1920, name:'TikTok · Shorts · Reels · 9:16 (1080×1920)' },
    square:   { w:1080, h:1080, name:'Instagram cuadrado · 1:1 (1080×1080)' },
    portrait: { w:1080, h:1350, name:'Instagram / Facebook · 4:5 (1080×1350)' },
  };
  function fillFormatSelect(sel, def){
    sel.innerHTML = Object.entries(FORMATS).map(([k, f]) => `<option value="${k}">${f.name}</option>`).join('');
    sel.value = def;
  }

  /* ---------- utilidades ---------- */
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const ease = {
    out: p => 1 - Math.pow(1 - clamp(p), 3),
    inOut: p => { p = clamp(p); return p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; },
    back: p => { p = clamp(p); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); },
  };
  const fmt = s => { if (!isFinite(s) || s < 0) s = 0; const m = Math.floor(s / 60); return m + ':' + String(Math.floor(s - m * 60)).padStart(2, '0'); };
  const fmtPrecise = s => { const m = Math.floor(s / 60), x = s - m * 60; return String(m).padStart(2, '0') + ':' + x.toFixed(2).padStart(5, '0'); };
  function parseTime(str){
    str = String(str).trim(); if (!str) return null;
    let s = 0; for (const part of str.split(':')) s = s * 60 + parseFloat(part.replace(',', '.'));
    return isFinite(s) ? s : null;
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const ICO = { ok:'circle-check', err:'circle-alert' };
  const cleanMsg = m => String(m).replace(/^[✔✖]\s*/, '');
  function setStatus(el, msg, cls){ el.className = 'status ' + (cls || ''); el.innerHTML = (ICO[cls] ? `<i data-lucide="${ICO[cls]}"></i> ` : '') + esc(cleanMsg(msg)); }
  function toast(msg, type = ''){
    let box = $('toasts'); if (!box){ box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
    const t = document.createElement('div'); t.className = 'toast ' + type; t.innerHTML = `<i data-lucide="${ICO[type] || 'info'}"></i><span>${esc(cleanMsg(msg))}</span>`; box.appendChild(t);
    setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = 0; setTimeout(() => t.remove(), 300); }, 3800);
  }
  function download(blob, name){
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  const safeName = s => s.replace(/[\\/:*?"<>|]/g, '').trim();

  /* ---------- tabs ---------- */
  function initTabs(root = document){
    root.querySelectorAll('.tab').forEach(tab => tab.onclick = () => showTab(tab.dataset.tab));
  }
  function showTab(name){
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.dataset.tab === name));
    document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === 'pane-' + name));
  }

  /* ---------- carga de medios ---------- */
  function loadMedia(file){
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      if (file.type.startsWith('video')){
        const v = document.createElement('video'); v.src = url; v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
        v.onloadeddata = () => res({ type:'video', el:v, name:file.name }); v.onerror = () => rej(new Error('No se pudo abrir el video'));
      } else {
        const img = new Image(); img.onload = () => res({ type:'image', el:img, name:file.name }); img.onerror = () => rej(new Error('No se pudo abrir la imagen')); img.src = url;
      }
    });
  }
  const mediaSize = m => m.type === 'video' ? [m.el.videoWidth, m.el.videoHeight] : [m.el.naturalWidth, m.el.naturalHeight];
  const mediaReady = m => m && (m.type === 'image' ? m.el.complete : m.el.readyState >= 2);

  /* ---------- dibujo ---------- */
  function drawCover(ctx, m, W, H, zoom = 1, panX = 0, panY = 0){
    const [w, h] = mediaSize(m); if (!w || !h) return;
    const sc = Math.max(W / w, H / h) * zoom, dw = w * sc, dh = h * sc;
    const ox = (dw - W) / 2, oy = (dh - H) / 2;
    ctx.drawImage(m.el, (W - dw) / 2 + panX * ox, (H - dh) / 2 + panY * oy, dw, dh);
  }
  function gradientBg(ctx, W, H, t, c1, c2){
    const a = t * 0.12, R = Math.max(W, H);
    const g = ctx.createLinearGradient(W / 2 + Math.cos(a) * R, H / 2 + Math.sin(a) * R, W / 2 - Math.cos(a) * R, H / 2 - Math.sin(a) * R);
    g.addColorStop(0, c1); g.addColorStop(1, c2);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // brillo suave que se mueve
    const rg = ctx.createRadialGradient(W * (.5 + .3 * Math.sin(t * .2)), H * (.4 + .2 * Math.cos(t * .17)), 0, W / 2, H / 2, R * .7);
    rg.addColorStop(0, 'rgba(255,255,255,.10)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
  }
  const hash = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
  function particles(ctx, W, H, t, color = '#ffffff', count = 46){
    ctx.save(); ctx.fillStyle = color;
    const k = Math.min(W, H) / 1080;
    for (let i = 0; i < count; i++){
      const sp = 18 + hash(i + 3) * 50, r = (2 + hash(i + 7) * 7) * k;
      const y = H + 20 - ((t * sp * k + hash(i + 11) * (H + 40)) % (H + 40));
      const x = hash(i) * W + Math.sin(t * .6 + i) * 22 * k;
      ctx.globalAlpha = .08 + hash(i + 5) * .22;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  function wrap(ctx, text, maxW){
    const words = String(text).split(/\s+/).filter(Boolean); const rows = []; let cur = '';
    for (const w of words){ const test = cur ? cur + ' ' + w : w; if (ctx.measureText(test).width > maxW && cur){ rows.push(cur); cur = w; } else cur = test; }
    if (cur) rows.push(cur); return rows;
  }
  function shadow(ctx, on, k = 1){
    if (on){ ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 26 * k; ctx.shadowOffsetY = 4 * k; }
    else { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; }
  }
  function roundRect(ctx, x, y, w, h, r){
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  /* ---------- línea de tiempo (tira de bloques bajo el video) ---------- */
  function drawStrip(cv, segs, t, dur){
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr)){ cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    if (!isFinite(dur) || dur <= 0){ c.fillStyle = '#8d95a7'; c.font = '12px Segoe UI'; c.fillText('La línea de tiempo aparece al cargar el audio', 12, h / 2 + 4); return; }
    const X = s => 8 + (s / dur) * (w - 16);
    c.fillStyle = '#0c0f14'; c.fillRect(8, 22, w - 16, h - 30);
    for (let s = 0; s <= dur; s += dur > 240 ? 30 : dur > 60 ? 10 : 5){ c.fillStyle = '#5b6375'; c.font = '10px Segoe UI'; c.fillText(fmt(s), X(s) + 2, 13); c.fillRect(X(s), 16, 1, 5); }
    segs.forEach((s, i) => {
      const x0 = X(s.start), x1 = Math.max(x0 + 2, X(s.end) - 1);
      c.fillStyle = s.color || (i % 2 ? '#7c5cff' : '#ff3d6e'); c.globalAlpha = s.active ? 1 : .55;
      roundRect(c, x0, 26, x1 - x0, h - 38, 4); c.fill(); c.globalAlpha = 1;
      if (x1 - x0 > 40){ c.save(); c.beginPath(); c.rect(x0, 26, x1 - x0 - 4, h - 38); c.clip(); c.fillStyle = '#fff'; c.font = '600 11px Segoe UI'; c.fillText(s.label || '', x0 + 5, 26 + (h - 38) / 2 + 4); c.restore(); }
    });
    const px = X(t); c.fillStyle = '#fff'; c.fillRect(px - 1, 16, 2, h - 18);
    c.beginPath(); c.moveTo(px - 5, 16); c.lineTo(px + 5, 16); c.lineTo(px, 22); c.fill();
  }
  function stripSeek(cv, dur, ev){ const r = cv.getBoundingClientRect(); return clamp((ev.clientX - r.left - 8) / (r.width - 16)) * dur; }

  /* ---------- audio: mezcla, analizador y salida para grabar ---------- */
  class Mixer {
    constructor(){ this.ctx = null; this.nodes = new Map(); }
    ensure(){
      if (!this.ctx){
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.analyser = this.ctx.createAnalyser(); this.analyser.fftSize = 256; this.analyser.smoothingTimeConstant = .8;
        this.freq = new Uint8Array(this.analyser.frequencyBinCount);
        this.dest = this.ctx.createMediaStreamDestination();
        this.analyser.connect(this.ctx.destination); this.analyser.connect(this.dest);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this;
    }
    add(el, gain = 1){
      this.ensure(); if (this.nodes.has(el)) return this.nodes.get(el);
      const src = this.ctx.createMediaElementSource(el), g = this.ctx.createGain(); g.gain.value = gain;
      src.connect(g); g.connect(this.analyser); this.nodes.set(el, g); return g;
    }
    gain(el, v){ const g = this.nodes.get(el); if (g) g.gain.value = v; }
    levels(){ if (!this.ctx) return null; this.analyser.getByteFrequencyData(this.freq); return this.freq; }
  }

  /* ---------- WAV ---------- */
  function encodeWav(samples, sr){
    const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
    v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, samples.length * 2, true);
    for (let i = 0, o = 44; i < samples.length; i++, o += 2){ const s = clamp(samples[i], -1, 1); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return new Blob([buf], { type:'audio/wav' });
  }

  /* ---------- exportación ---------- */
  function pickMime(){
    const c = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4',
               'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    return c.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
  }
  /** Graba el canvas + audio mientras suena `media` desde 0 hasta el final. */
  function record({ canvas, mixer, media, bitrate, fps = 30, onStart, onDone, onCancel }){
    const mime = pickMime();
    if (!mime) throw new Error('Tu navegador no puede grabar video. Usa Chrome o Edge.');
    mixer.ensure();
    const stream = canvas.captureStream(fps);
    mixer.dest.stream.getAudioTracks().forEach(tr => stream.addTrack(tr));
    const chunks = []; let cancelled = false;
    const rec = new MediaRecorder(stream, { mimeType:mime, videoBitsPerSecond:bitrate, audioBitsPerSecond:192000 });
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      media.removeEventListener('ended', end); media.pause();
      stream.getVideoTracks().forEach(t => t.stop());
      if (cancelled) return onCancel && onCancel();
      onDone(new Blob(chunks, { type:mime.split(';')[0] }), mime.includes('mp4') ? 'mp4' : 'webm');
    };
    const end = () => { if (rec.state !== 'inactive') rec.stop(); };
    media.addEventListener('ended', end);
    media.currentTime = 0;
    setTimeout(() => { rec.start(1000); media.play(); onStart && onStart(mime); }, 350);
    return { cancel(){ cancelled = true; end(); } };
  }

  /* ---------- iconos (Lucide, guardada en assets/vendor) ---------- */
  let iconTimer = 0;
  function icons(){ if (window.lucide) lucide.createIcons({ attrs:{ 'stroke-width':2, 'aria-hidden':'true' } }); }
  const queueIcons = () => { if (!iconTimer) iconTimer = requestAnimationFrame(() => { iconTimer = 0; icons(); }); };
  (function loadIcons(){
    const base = (document.currentScript && document.currentScript.src) ? document.currentScript.src.replace(/core\.js.*$/, '') : 'assets/';
    const sc = document.createElement('script'); sc.src = base + 'vendor/lucide.min.js';
    sc.onload = () => {
      icons();
      new MutationObserver(ms => { if (ms.some(m => [...m.addedNodes].some(n => n.nodeType === 1 && (n.matches('i[data-lucide]') || n.querySelector('i[data-lucide]'))))) queueIcons(); })
        .observe(document.documentElement, { childList:true, subtree:true });
    };
    document.head.appendChild(sc);
  })();
  function setPlayIcon(btn, playing){ btn.innerHTML = `<i data-lucide="${playing ? 'pause' : 'play'}"></i>`; btn.title = playing ? 'Pausa (Espacio)' : 'Reproducir (Espacio)'; }


  /* ---------- logo de StudioX: usa tus PNG de assets/brand si existen; si no, el SVG ---------- */
  const logo = (cls = 'logo') => `<img class="${cls} brandimg" src="assets/brand/logo.png" alt="StudioX">`;
  (function favicon(){ const l = document.createElement('link'); l.rel = 'icon'; l.type = 'image/png'; l.href = 'assets/brand/favicon.png'; document.head.appendChild(l); })();
  /* ---------- menú lateral (StudioX) ---------- */
  const NAV = [
    { sec:'Crear' },
    { id:'home',   href:'menu.html',      ico:'house', label:'Inicio' },
    { id:'lyric',  href:'lyric.html',     ico:'music-4', label:'Video Lyric' },
    { id:'social', href:'social.html',    ico:'smartphone', label:'Video para redes' },
    { id:'anim',   href:'animacion.html', ico:'sparkles', label:'Video Animación' },
    { id:'reel',   href:'reel.html',      ico:'mic-vocal', label:'Reel musical' },
    { id:'clipcut', href:'clipcut.html',  ico:'scissors-line-dashed', label:'ClipCut' },
  ];
  function shell(active, opts = {}){
    document.body.classList.add('shell');
    const min = localStorage.getItem('sx_sb_min');
    if (min === '1' || (min === null && opts.compact)) document.body.classList.add('sb-min');
    const nav = NAV.map(n => n.sec ? `<div class="sb-sec">${n.sec}</div>` :
      `<a href="${n.href}" class="${n.id === active ? 'on' : ''}" title="${n.label}"><span class="sb-ico"><i data-lucide="${n.ico}"></i></span><span class="sb-lbl">${n.label}</span>${n.tag ? `<span class="sb-new">${n.tag}</span>` : ''}</a>`).join('');
    const sb = document.createElement('aside'); sb.className = 'sb';
    sb.innerHTML = `<a class="sb-brand" href="menu.html">${logo("logo")}<span>Studio<em>X</em></span></a>
      <nav class="sb-nav">${nav}</nav>
      <div class="sb-foot">
        <div class="sb-user"><div class="avatar">${esc((user() || 'D')[0].toUpperCase())}</div><span class="sb-lbl">${esc(user() || '')}</span></div>
        <button class="sb-btn" id="sbToggle" title="Contraer / expandir menú"><span class="sb-ico"><i data-lucide="panel-left-close"></i></span><span class="sb-lbl">Contraer menú</span></button>
        <button class="sb-btn" id="sbLogout" title="Cerrar sesión"><span class="sb-ico"><i data-lucide="log-out"></i></span><span class="sb-lbl">Cerrar sesión</span></button>
      </div>`;
    document.body.prepend(sb);
    $('sbToggle').onclick = () => { const on = document.body.classList.toggle('sb-min'); $('sbToggle').querySelector('.sb-ico').innerHTML = `<i data-lucide="${on ? 'panel-left-open' : 'panel-left-close'}"></i>`; localStorage.setItem('sx_sb_min', on ? '1' : '0'); window.dispatchEvent(new Event('resize')); };
    $('sbLogout').onclick = logout;
  }

  /* ---------- servidor ---------- */
  async function api(path, body){
    if (location.protocol === 'file:') throw new Error('Abre la app con iniciar.bat para usar esta función.');
    const r = await fetch(path, body === undefined ? {} : { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) });
    let j; try { j = await r.json(); } catch { throw new Error('El servidor no respondió. ¿Está abierta la ventana de StudioX?'); }
    if (!j.ok) throw new Error(j.error || 'Error desconocido');
    return j;
  }
  function upload(file, onProgress, name){
    return new Promise((res, rej) => {
      const x = new XMLHttpRequest();
      x.open('PUT', '/api/upload?name=' + encodeURIComponent(name || file.name || 'archivo'));
      x.upload.onprogress = e => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
      x.onload = () => { try { const j = JSON.parse(x.responseText); j.ok ? res(j) : rej(new Error(j.error)); } catch { rej(new Error('Error al subir el archivo.')); } };
      x.onerror = () => rej(new Error('No se pudo subir el archivo.'));
      x.send(file);
    });
  }
  async function waitJob(id, onProgress){
    for (;;){
      await new Promise(r => setTimeout(r, 700));
      const { job } = await api('/api/jobs/' + id);
      if (onProgress) onProgress(job.progress, job.message);
      if (job.status === 'done') return job.result;
      if (job.status === 'error') throw new Error(job.error || 'El trabajo falló.');
    }
  }
  const tc = s => { s = Math.max(0, s || 0); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = Math.floor(s) % 60, f = Math.floor((s % 1) * 30);
    return [h, m, x, f].map(v => String(v).padStart(2, '0')).join(':'); };

  return { logo, $, login, user, requireLogin, logout, shell, icons, setPlayIcon, api, upload, waitJob, tc, FORMATS, fillFormatSelect, clamp, ease, fmt, fmtPrecise, parseTime, esc,
           setStatus, toast, download, safeName, initTabs, showTab, loadMedia, mediaSize, mediaReady, drawCover, gradientBg,
           particles, wrap, shadow, roundRect, drawStrip, stripSeek, Mixer, encodeWav, pickMime, record };
})();
