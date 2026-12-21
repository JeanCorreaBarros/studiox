/* StudioX · Estudio de Video Lyric */
(() => {
const { $, ease, clamp, fmt, fmtPrecise, parseTime, esc, setStatus, toast } = VL;
const cv = $('cv'), ctx = cv.getContext('2d'), audio = $('audio'), strip = $('strip');
const mixer = new VL.Mixer();
const STORE = 'vl_lyric_v2';

let W = 1920, H = 1080;
let lines = [];                 // {t:number|null, text:string}
let bg = null;                  // {type, el, name}
let syncing = false, syncIdx = 0;
let exporting = null, lastCur = -2;
const S = {};

/* ================= ajustes ================= */
const STYLE_IDS = ['font','anim','color','hl','pos','case','bg1','bg2','title','artist','size','dim','blur','trans','quality',
                   'karaoke','showNext','shadow','showTitle','corner','viz','kenburns','particles','format'];
function readStyle(){
  for (const id of STYLE_IDS){ const el = $(id); S[id] = el.type === 'checkbox' ? el.checked : (el.type === 'range' ? +el.value : el.value); }
  $('sizeV').textContent = S.size + 'px'; $('dimV').textContent = S.dim + '%'; $('blurV').textContent = S.blur + 'px';
  $('transV').textContent = (S.trans / 10).toFixed(1) + ' s';
  save();
}
function applyFormat(){
  const f = VL.FORMATS[$('format').value]; W = cv.width = f.w; H = cv.height = f.h;
}
VL.fillFormatSelect($('format'), 'youtube');

/* ================= guardado automático ================= */
let saveT = 0;
function save(){
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    const st = {}; for (const id of STYLE_IDS) st[id] = S[id];
    localStorage.setItem(STORE, JSON.stringify({ st, lines, text: $('lyricsText').value }));
  }, 400);
}
function restore(){
  try {
    const d = JSON.parse(localStorage.getItem(STORE) || 'null'); if (!d) return;
    for (const [id, v] of Object.entries(d.st || {})){ const el = $(id); if (!el) continue; if (el.type === 'checkbox') el.checked = v; else el.value = v; }
    $('lyricsText').value = d.text || '';
    lines = Array.isArray(d.lines) ? d.lines : [];
  } catch {}
}

/* ================= música ================= */
function setAudio(blob, name){
  if (audio.src) URL.revokeObjectURL(audio.src);
  audio.src = URL.createObjectURL(blob); audio.load();
  setStatus($('audioStatus'), '✔ Audio cargado: ' + name, 'ok');
  if (!$('title').value) $('title').value = name.replace(/\.[^.]+$/, '');
  readStyle();
}
let audioBlob = null, audioFileName = '', audioUpload = null;   // para Whisper
$('audioFile').onchange = e => { const f = e.target.files[0]; if (f){ audioBlob = f; audioFileName = f.name; audioUpload = null; setAudio(f, f.name); } };
$('ytBtn').onclick = async () => {
  const url = $('ytUrl').value.trim(), st = $('audioStatus');
  if (!url) return setStatus(st, 'Pega un link de YouTube primero.', 'err');
  if (location.protocol === 'file:') return setStatus(st, 'Para links de YouTube abre la app con iniciar.bat.', 'err');
  $('ytBtn').disabled = true; setStatus(st, 'Descargando audio de YouTube…');
  try {
    const j = await (await fetch('/api/youtube', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ url }) })).json();
    if (!j.ok) throw new Error(j.error);
    const blob = await (await fetch(j.file)).blob();
    if (j.title) $('title').value = j.title;
    if (j.artist && !$('artist').value) $('artist').value = j.artist;
    audioBlob = blob; audioFileName = j.file.split('/').pop(); audioUpload = null;
    setAudio(blob, j.title || 'YouTube');
  } catch (err){ setStatus(st, '✖ ' + err.message, 'err'); }
  $('ytBtn').disabled = false;
};

/* ================= letra ================= */
function parseLyrics(txt){
  const out = [], tag = /\[(\d+):(\d+(?:[.,]\d+)?)\]/g; let timed = false;
  for (const raw of txt.replace(/\r/g, '').split('\n')){
    if (/^\[(ar|ti|al|by|offset|length|re|ve):/i.test(raw.trim())) continue;
    const times = [...raw.matchAll(tag)], text = raw.replace(tag, '').trim();
    if (times.length){ timed = true; for (const m of times) out.push({ t: +m[1] * 60 + parseFloat(m[2].replace(',', '.')), text }); }
    else if (text) out.push({ t:null, text });
  }
  if (timed) out.sort((a, b) => (a.t ?? 1e9) - (b.t ?? 1e9));
  return out;
}
function applyLyrics(txt){
  lines = parseLyrics(txt);
  const ti = txt.match(/\[ti:(.*?)\]/i), ar = txt.match(/\[ar:(.*?)\]/i);
  if (ti && !$('title').value) $('title').value = ti[1].trim();
  if (ar && !$('artist').value) $('artist').value = ar[1].trim();
  readStyle(); renderLines();
  const st = $('lyricsStatus');
  if (!lines.length) return setStatus(st, 'No encontré texto en la letra.', 'err');
  const pend = lines.filter(l => l.t == null).length;
  setStatus(st, `✔ ${lines.length} líneas cargadas. ` + (pend ? 'Ahora pulsa "Sincronizar".' : 'Ya tienen tiempos.'), 'ok');
}
$('lyricsFile').onchange = async e => { const f = e.target.files[0]; if (!f) return; const t = await f.text(); $('lyricsText').value = t; applyLyrics(t); };
$('applyLyrics').onclick = () => applyLyrics($('lyricsText').value);

function renderLines(){
  const box = $('lines'); box.innerHTML = '';
  if (!lines.length){ box.innerHTML = '<div class="empty">Aún no hay letra. Agrégala en la pestaña <b>2 · Letra</b>.</div>'; return; }
  const frag = document.createDocumentFragment();
  lines.forEach((l, i) => {
    const d = document.createElement('div'); d.className = 'ln'; d.dataset.i = i;
    d.innerHTML = `<span class="n">${i + 1}</span><input type="text" class="t" placeholder="--:--">
      <input type="text" class="x"><button class="btn sm icon set" title="Poner el tiempo actual"><i data-lucide="timer"></i></button>
      <button class="btn sm icon go" title="Escuchar desde aquí"><i data-lucide="play"></i></button>`;
    d.querySelector('.t').value = l.t == null ? '' : fmtPrecise(l.t);
    d.querySelector('.x').value = l.text;
    d.querySelector('.t').onchange = e => { l.t = parseTime(e.target.value); if (lines.every(x => x.t != null)){ lines.sort((a, b) => a.t - b.t); renderLines(); } save(); };
    d.querySelector('.x').oninput = e => { l.text = e.target.value; save(); };
    d.querySelector('.set').onclick = () => { l.t = audio.currentTime; d.querySelector('.t').value = fmtPrecise(l.t); save(); };
    d.querySelector('.go').onclick = () => { if (l.t != null){ seekTo(Math.max(0, l.t - 1)); play(); } };
    frag.appendChild(d);
  });
  box.appendChild(frag); lastCur = -2; save();
}
function refreshTimes(){
  document.querySelectorAll('#lines .ln').forEach(d => { const l = lines[d.dataset.i]; if (l) d.querySelector('.t').value = l.t == null ? '' : fmtPrecise(l.t); });
  save();
}
function lineIdx(t){ let idx = -1; for (let i = 0; i < lines.length; i++){ const lt = lines[i].t; if (lt == null) continue; if (lt <= t) idx = i; else break; } return idx; }
function nextTimed(i){ for (let j = i + 1; j < lines.length; j++) if (lines[j].t != null) return j; return -1; }
function prevTimed(i){ for (let j = i - 1; j >= 0; j--) if (lines[j].t != null) return j; return -1; }

$('autoBtn').onclick = () => {
  if (!lines.length) return toast('Agrega la letra primero.', 'err');
  const d = audio.duration; if (!isFinite(d)) return toast('Carga primero la música.', 'err');
  const a = Math.min(8, d * .05), b = d - Math.min(8, d * .05);
  lines.forEach((l, i) => l.t = a + (b - a) * i / lines.length); refreshTimes();
  toast('Tiempos repartidos. Ajusta los que no coincidan.', 'ok');
};
/* ✨ sincronización automática con Whisper */
$('whisperBtn').onclick = async () => {
  if (!lines.length) applyLyrics($('lyricsText').value);
  if (!lines.length) return toast('Agrega la letra primero (pestaña 2).', 'err');
  if (!audioBlob) return toast('Carga la música primero (pestaña 1). Si la cargaste antes, vuelve a elegirla.', 'err');
  const btn = $('whisperBtn'), st = $('whisperStatus'); btn.disabled = true;
  try {
    if (!audioUpload){ st.textContent = 'Subiendo audio…'; audioUpload = (await VL.upload(audioBlob, p => st.textContent = `Subiendo audio… ${Math.round(p * 100)}%`, audioFileName)).id; }
    const { job } = await VL.api('/api/whisper/align', { upload:audioUpload, lines:lines.map(l => l.text), model:'small', language:'es' });
    const res = await VL.waitJob(job, (p, m) => st.textContent = `${Math.round(p * 100)}% · ${m}`);
    res.lines.forEach((r, i) => { if (lines[i]) lines[i].t = Math.max(0, r.t - .15); });
    refreshTimes(); save(); st.textContent = '';
    toast(`✔ Whisper sincronizó la letra: ${res.found} de ${res.total} líneas encontradas en la voz. Revisa y ajusta si hace falta.`, 'ok');
  } catch (e){ st.textContent = ''; toast(e.message, 'err'); }
  btn.disabled = false;
};
const shiftAll = d => { lines.forEach(l => { if (l.t != null) l.t = Math.max(0, l.t + d); }); refreshTimes(); };
$('shiftMinus').onclick = () => shiftAll(-0.2);
$('shiftPlus').onclick = () => shiftAll(0.2);
$('lrcBtn').onclick = () => {
  let s = ''; if (S.title) s += `[ti:${S.title}]\n`; if (S.artist) s += `[ar:${S.artist}]\n`;
  for (const l of lines) s += (l.t != null ? `[${fmtPrecise(l.t)}]` : '') + l.text + '\n';
  VL.download(new Blob([s], { type:'text/plain' }), VL.safeName(S.title || 'letra') + '.lrc');
};

/* ================= sincronizar ================= */
function showNextSync(){ $('syncNext').textContent = syncIdx < lines.length ? `Siguiente (${syncIdx + 1}/${lines.length}): ${lines[syncIdx].text}` : ''; }
function startSync(){
  if (!lines.length) applyLyrics($('lyricsText').value);
  if (!lines.length) return toast('Agrega la letra primero (pestaña 2).', 'err');
  if (!audio.src) return toast('Carga primero la música (pestaña 1).', 'err');
  document.activeElement.blur();
  syncing = true; syncIdx = 0; lines.forEach(l => l.t = null); refreshTimes();
  $('syncBanner').classList.add('on'); showNextSync(); seekTo(0); play();
}
function stopSync(){ syncing = false; $('syncBanner').classList.remove('on'); }
$('syncBtn').onclick = startSync; $('syncBtn2').onclick = startSync;

document.addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  if (syncing){
    if (e.code === 'Space'){ e.preventDefault(); if (syncIdx < lines.length){ lines[syncIdx].t = audio.currentTime; syncIdx++; refreshTimes(); showNextSync(); } if (syncIdx >= lines.length){ stopSync(); toast('¡Letra sincronizada!', 'ok'); } }
    else if (e.code === 'Backspace'){ e.preventDefault(); if (syncIdx > 0){ syncIdx--; lines[syncIdx].t = null; refreshTimes(); showNextSync(); seekTo(Math.max(0, audio.currentTime - 3)); } }
    else if (e.code === 'Escape') stopSync();
    return;
  }
  if (e.code === 'Space' && !typing && !exporting){ e.preventDefault(); audio.paused ? play() : pause(); }
});

/* ================= fondo ================= */
$('bgFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { if (bg && bg.type === 'video') bg.el.pause(); bg = await VL.loadMedia(f); $('bgName').textContent = bg.name; if (!audio.paused && bg.type === 'video') bg.el.play(); }
  catch (err){ toast(err.message, 'err'); }
};
$('bgClear').onclick = () => { if (bg && bg.type === 'video') bg.el.pause(); bg = null; $('bgFile').value = ''; $('bgName').textContent = ''; };

/* ================= reproducción ================= */
function play(){ if (!audio.src) return toast('Carga primero la música.', 'err'); mixer.add(audio); audio.play(); }
function pause(){ audio.pause(); }
function seekTo(t){ audio.currentTime = t; if (bg && bg.type === 'video' && bg.el.duration) bg.el.currentTime = t % bg.el.duration; }
audio.onplay = () => { VL.setPlayIcon($('playBtn'), true); if (bg && bg.type === 'video') bg.el.play(); };
audio.onpause = () => { VL.setPlayIcon($('playBtn'), false); if (bg && bg.type === 'video') bg.el.pause(); };
$('playBtn').onclick = () => audio.paused ? play() : pause();
strip.onclick = e => { if (isFinite(audio.duration) && !exporting) seekTo(VL.stripSeek(strip, audio.duration, e)); };

/* ================= dibujo ================= */
const K = () => Math.min(W, H) / 1080;
const fontOf = s => S.font.replace('{s}', Math.round(s));
const caseOf = s => S.case === 'upper' ? s.toUpperCase() : s;

function baseY(blockH, extra){
  if (S.pos === 'top') return H * .14;
  if (S.pos === 'bottom') return H * .86 - blockH - extra;
  return H / 2 - blockH / 2;
}

/** Dibuja un bloque de letra (puede envolverse en varias filas) */
function drawBlock(text, o){
  const size = S.size * K();
  ctx.font = fontOf(size); ctx.textBaseline = 'top';
  const rows = VL.wrap(ctx, text, W * .86);
  const lh = size * 1.22, blockH = rows.length * lh;
  const nextExtra = S.showNext ? size * .95 : 0;
  const y0 = baseY(blockH, nextExtra) + (o.dy || 0);
  ctx.save();
  ctx.globalAlpha = clamp(o.alpha);
  if (o.blur > .3) ctx.filter = `blur(${o.blur.toFixed(1)}px)`;
  if (o.scale && o.scale !== 1){ const cy = y0 + blockH / 2; ctx.translate(W / 2, cy); ctx.scale(o.scale, o.scale); ctx.translate(-W / 2, -cy); }
  VL.shadow(ctx, S.shadow, K());

  const total = text.length, words = text.split(/\s+/).length;
  let shown = total, wShown = words;
  if (o.entrance && S.anim === 'type') shown = Math.floor(total * clamp(o.age / Math.min(1.6, o.dur * .6)));
  if (o.entrance && S.anim === 'words') wShown = Math.ceil(words * clamp(o.age / Math.max(.3, o.dur * .7)));
  const kp = S.karaoke ? (o.karaokeFull ? 1 : clamp(o.age / (o.dur * .9))) : 0;

  let used = 0, wUsed = 0;
  rows.forEach((row, r) => {
    const y = y0 + r * lh, rowStart = used;
    let vis = row;
    if (o.entrance && S.anim === 'type') vis = row.slice(0, Math.max(0, shown - used));
    if (o.entrance && S.anim === 'words'){ const ws = row.split(' '); vis = ws.slice(0, Math.max(0, wShown - wUsed)).join(' '); wUsed += ws.length; }
    used += row.length + 1;
    if (!vis) return;
    const fullW = ctx.measureText(row).width, x0 = W / 2 - fullW / 2;
    ctx.textAlign = 'left'; ctx.fillStyle = S.color; ctx.fillText(vis, x0, y);
    if (kp > 0){
      const rp = clamp((kp - rowStart / total) / ((row.length + 1) / total));
      if (rp > 0){ ctx.save(); ctx.beginPath(); ctx.rect(x0 - 10, y - 20, (fullW + 20) * rp, lh + 40); ctx.clip(); VL.shadow(ctx, false); ctx.fillStyle = S.hl; ctx.fillText(vis, x0, y); ctx.restore(); }
    }
  });
  ctx.restore();
  return { y0, blockH, size };
}

function drawLyric(t){
  const i = lineIdx(t); if (i < 0) return;
  const TR = S.trans / 10, k = K();
  const cur = lines[i], nx = nextTimed(i), pi = prevTimed(i);
  const end = nx >= 0 ? lines[nx].t : cur.t + 6;
  const age = t - cur.t, dur = Math.max(.3, end - cur.t);
  // la línea anterior sale primero y la nueva entra un instante después: sin encimarse
  const pOut = ease.inOut(age / (TR * .6));
  const p = ease.inOut((age - TR * .3) / (TR * .7));
  const step = S.size * k;

  if (pi >= 0 && pOut < 1 && lines[pi].text){
    const o = { alpha: 1 - pOut, age: 99, dur: 99, karaokeFull: true };
    if (S.anim === 'slide') o.dy = -pOut * step * .8;
    if (S.anim === 'zoom') o.scale = 1 + .1 * pOut;
    if (S.anim === 'blur') o.blur = pOut * 14 * k;
    drawBlock(caseOf(lines[pi].text), o);
  }
  // línea que entra
  if (!cur.text) return;
  const o = { alpha: p, age: Math.max(0, age - TR * .3), dur, entrance: true };
  if (S.anim === 'slide') o.dy = (1 - p) * step * .6;
  if (S.anim === 'zoom') o.scale = .88 + .12 * p;
  if (S.anim === 'blur') o.blur = (1 - p) * 16 * k;
  if (nx < 0) o.alpha *= clamp((end - t) / TR);   // la última línea se desvanece
  const g = drawBlock(caseOf(cur.text), o);

  // siguiente línea (vista previa pequeña)
  if (S.showNext && nx >= 0 && lines[nx].text){
    const nt = caseOf(lines[nx].text), size = g.size * .55;
    ctx.save(); ctx.font = fontOf(size); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    VL.shadow(ctx, S.shadow, k); ctx.globalAlpha = .42 * p * (1 - ease.inOut((t - (end - TR)) / TR));
    const rows = VL.wrap(ctx, nt, W * .8); ctx.fillStyle = S.color;
    ctx.fillText(rows[0] + (rows.length > 1 ? '…' : ''), W / 2, g.y0 - (o.dy || 0) + g.blockH + g.size * .35);
    ctx.restore();
  }
}

function drawTitleCard(t){
  if (!S.showTitle || (!S.title && !S.artist)) return;
  const first = lines.find(l => l.t != null);
  const endT = first ? Math.min(first.t, 10) : 6, TR = Math.max(.4, S.trans / 10);
  const a = Math.min(ease.inOut(t / .9), ease.inOut((endT - t) / TR)); if (a <= 0) return;
  const k = K(), size = S.size * k * 1.3;
  ctx.save(); ctx.globalAlpha = a; VL.shadow(ctx, S.shadow, k); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.translate(0, (1 - ease.out(t / 1.2)) * 30 * k);
  ctx.font = fontOf(size); ctx.fillStyle = S.color;
  const rows = VL.wrap(ctx, S.title || '', W * .82), lh = size * 1.15;
  const y = H / 2 - (rows.length * lh) / 2 - (S.artist ? size * .3 : 0);
  rows.forEach((r, j) => ctx.fillText(r, W / 2, y + j * lh + lh / 2));
  if (S.artist){ ctx.font = fontOf(size * .45); ctx.fillStyle = S.hl; ctx.fillText(S.artist, W / 2, y + rows.length * lh + size * .4); }
  ctx.restore();
}

function drawViz(){
  if (!S.viz) return; const f = mixer.levels(); if (!f) return;
  const n = 64, bw = W / n, maxH = 140 * K();
  ctx.save(); ctx.globalAlpha = .5;
  const g = ctx.createLinearGradient(0, H - maxH, 0, H); g.addColorStop(0, S.hl); g.addColorStop(1, S.color); ctx.fillStyle = g;
  for (let i = 0; i < n; i++){ const v = f[Math.floor(i * f.length * .75 / n)] / 255, h = Math.max(3, v * v * maxH); ctx.fillRect(i * bw + 3, H - h, bw - 6, h); }
  ctx.restore();
}

function drawCorner(){
  if (!S.corner || (!S.title && !S.artist)) return;
  const k = K();
  ctx.save(); ctx.globalAlpha = .85; VL.shadow(ctx, true, k * .6); ctx.font = `600 ${Math.round(30 * k)}px Montserrat, sans-serif`;
  ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = '#fff';
  ctx.fillText([S.title, S.artist].filter(Boolean).join(' — '), 50 * k, 44 * k); ctx.restore();
}

function draw(t){
  ctx.save(); ctx.globalAlpha = 1; VL.shadow(ctx, false);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  if (S.blur) ctx.filter = `blur(${S.blur}px)`;
  if (bg && VL.mediaReady(bg)){
    const z = bg.type === 'image' && S.kenburns ? 1.06 + .05 * Math.sin(t / 12) : 1;
    VL.drawCover(ctx, bg, W, H, z, .5 * Math.sin(t / 17), .5 * Math.cos(t / 19));
  } else VL.gradientBg(ctx, W, H, t, S.bg1, S.bg2);
  ctx.filter = 'none';
  ctx.fillStyle = `rgba(0,0,0,${S.dim / 100})`; ctx.fillRect(0, 0, W, H);
  ctx.restore();
  if (S.particles) VL.particles(ctx, W, H, t, S.hl);
  drawViz(); drawTitleCard(t); drawLyric(t); drawCorner();
}

/* ================= bucle principal ================= */
function loop(){
  const t = audio.currentTime || 0, d = audio.duration;
  if (bg && bg.type === 'video' && !audio.paused && bg.el.duration){
    const want = t % bg.el.duration; if (Math.abs(bg.el.currentTime - want) > .5) bg.el.currentTime = want;
  }
  draw(t);
  $('timeLbl').textContent = fmt(t) + ' / ' + fmt(d);
  const cur = lineIdx(t);
  const segs = [];
  lines.forEach((l, i) => { if (l.t == null) return; const n = nextTimed(i); segs.push({ start:l.t, end: n >= 0 ? lines[n].t : Math.min(d || l.t + 4, l.t + 4), label:l.text, active: i === cur }); });
  VL.drawStrip(strip, segs, t, d);
  if (cur !== lastCur){
    document.querySelectorAll('#lines .ln.cur').forEach(el => el.classList.remove('cur'));
    const el = document.querySelector(`#lines .ln[data-i="${cur}"]`);
    if (el){ el.classList.add('cur'); if (!audio.paused) el.scrollIntoView({ block:'nearest', behavior:'smooth' }); }
    lastCur = cur;
  }
  if (exporting && isFinite(d)){ $('exportBar').style.width = (t / d * 100) + '%'; $('exportTxt').textContent = `Grabando ${Math.round(t / d * 100)}%`; }
  requestAnimationFrame(loop);
}

/* ================= exportar ================= */
function lockUI(on){ document.querySelectorAll('.side button, .side input, .side select, #format, #exportBtn, #playBtn').forEach(el => el.disabled = on); $('exportBox').classList.toggle('on', on); }
$('exportBtn').onclick = async () => {
  if (!audio.src) return toast('Carga primero la música.', 'err');
  if (!lines.some(l => l.t != null)) return toast('Sincroniza la letra antes de crear el video.', 'err');
  stopSync(); mixer.add(audio); await document.fonts.ready;
  try {
    lockUI(true); $('exportBar').style.width = '0';
    exporting = VL.record({ canvas:cv, mixer, media:audio, bitrate:+S.quality,
      onStart: m => toast('Grabando en ' + (m.includes('mp4') ? 'MP4' : 'WebM') + '. No cambies de pestaña.'),
      onDone: (blob, ext) => {
        exporting = null; lockUI(false);
        const f = VL.FORMATS[S.format];
        const name = VL.safeName([S.artist, S.title].filter(Boolean).join(' - ') || 'video-lyric') + ` (Lyric ${f.w}x${f.h}).${ext}`;
        VL.download(blob, name); toast('✔ ¡Video listo! ' + name, 'ok');
      },
      onCancel: () => { exporting = null; lockUI(false); toast('Exportación cancelada.', 'err'); } });
  } catch (err){ exporting = null; lockUI(false); toast(err.message, 'err'); }
};
$('cancelExport').onclick = () => exporting && exporting.cancel();
window.addEventListener('beforeunload', e => { if (exporting){ e.preventDefault(); e.returnValue = ''; } });

/* ================= inicio ================= */
VL.initTabs();
restore();
applyFormat();
$('format').addEventListener('change', applyFormat);
document.querySelectorAll('.side input, .side select, #format').forEach(el => el.addEventListener('input', readStyle));
readStyle();
renderLines();
document.fonts.ready.then(() => requestAnimationFrame(loop));
})();
