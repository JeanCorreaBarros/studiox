/* StudioX · Estudio de videos para redes sociales (guion → voz → escenas animadas) */
(() => {
const { $, ease, clamp, fmt, esc, setStatus, toast } = VL;
const cv = $('cv'), ctx = cv.getContext('2d'), narr = $('narr'), music = $('music'), strip = $('strip');
const mixer = new VL.Mixer();
const STORE = 'vl_social_v1';

let W = 1080, H = 1920;
let scenes = [];          // {text, media, start, end, words:[{w,t,d}], chunks}
let bg = null, timed = false, stale = false, exporting = null, lastScene = -2;
const S = {};

const COUNTRIES = { MX:'México', CO:'Colombia', ES:'España', US:'EE. UU.', AR:'Argentina', CL:'Chile', PE:'Perú', VE:'Venezuela', DO:'Rep. Dominicana',
  PR:'Puerto Rico', EC:'Ecuador', GT:'Guatemala', HN:'Honduras', SV:'El Salvador', NI:'Nicaragua', CR:'Costa Rica', PA:'Panamá', PY:'Paraguay',
  UY:'Uruguay', BO:'Bolivia', CU:'Cuba', GQ:'Guinea Ecuatorial', GB:'Reino Unido', AU:'Australia', CA:'Canadá', IN:'India', IE:'Irlanda', BR:'Brasil', PT:'Portugal' };
const FALLBACK_VOICES = ['es-MX-DaliaNeural|Female','es-MX-JorgeNeural|Male','es-CO-SalomeNeural|Female','es-CO-GonzaloNeural|Male','es-US-PalomaNeural|Female',
  'es-US-AlonsoNeural|Male','es-ES-ElviraNeural|Female','es-ES-AlvaroNeural|Male','es-AR-ElenaNeural|Female','es-AR-TomasNeural|Male']
  .map(s => { const [id, gender] = s.split('|'); return { id, gender, locale:id.slice(0, 5) }; });

/* ================= ajustes ================= */
const IDS = ['script','hook','handle','voice','rate','pitch','gap','musicVol','bg1','bg2','dim','trans','transDur','kenburns','particles','progress',
             'quality','capStyle','chunk','capFont','capPos','capColor','capHl','capBox','hookBg','capSize','capUpper','capStroke','format'];
function read(){
  for (const id of IDS){ const el = $(id); S[id] = el.type === 'checkbox' ? el.checked : (el.type === 'range' ? +el.value : el.value); }
  $('gapV').textContent = (S.gap / 10).toFixed(1) + ' s'; $('musicVolV').textContent = S.musicVol + '%'; $('dimV').textContent = S.dim + '%';
  $('transDurV').textContent = (S.transDur / 10).toFixed(1) + ' s'; $('capSizeV').textContent = S.capSize + 'px';
  mixer.gain(music, S.musicVol / 100);
  if (timed) buildChunks();
  save();
}
function applyFormat(){ const f = VL.FORMATS[$('format').value]; W = cv.width = f.w; H = cv.height = f.h; }
VL.fillFormatSelect($('format'), 'vertical');
let saveT = 0;
function save(){ clearTimeout(saveT); saveT = setTimeout(() => { const o = {}; for (const id of IDS) o[id] = S[id]; localStorage.setItem(STORE, JSON.stringify(o)); }, 400); }
function restore(){
  try { const d = JSON.parse(localStorage.getItem(STORE) || 'null'); if (!d) return;
    for (const [id, v] of Object.entries(d)){ const el = $(id); if (!el || id === 'voice') continue; if (el.type === 'checkbox') el.checked = v; else el.value = v; }
    restore.voice = d.voice;
  } catch {}
}

/* ================= voces ================= */
function fillVoices(list){
  const lab = v => { const [lang, cc] = v.locale.split('-'); const name = v.id.split('-')[2].replace('Neural', '').replace('Multilingual', ' Multilingüe');
    return `${name} · ${COUNTRIES[cc] || cc}${lang !== 'es' ? ' (' + lang + ')' : ''} · ${v.gender === 'Female' ? 'Mujer' : 'Hombre'}`; };
  const groups = { es:'Español', en:'Inglés', pt:'Portugués' };
  $('voice').innerHTML = Object.entries(groups).map(([k, g]) => {
    const vs = list.filter(v => v.locale.startsWith(k)); if (!vs.length) return '';
    return `<optgroup label="${g}">` + vs.map(v => `<option value="${v.id}">${esc(lab(v))}</option>`).join('') + '</optgroup>';
  }).join('');
  $('voice').value = restore.voice && list.some(v => v.id === restore.voice) ? restore.voice : 'es-MX-DaliaNeural';
  read();
}
async function loadVoices(){
  fillVoices(FALLBACK_VOICES);
  if (location.protocol === 'file:') return;
  try { const j = await (await fetch('/api/voices')).json(); if (j.ok) fillVoices(j.voices); } catch {}
}

/* ================= escenas ================= */
function splitScript(txt){
  txt = txt.replace(/\r/g, '').trim(); if (!txt) return [];
  let parts = txt.split(/\n\s*\n/).map(s => s.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
  if (parts.length === 1 && txt.includes('\n')) parts = txt.split('\n').map(s => s.trim()).filter(Boolean);
  return parts;
}
$('makeScenes').onclick = () => {
  const parts = splitScript($('script').value || $('script').placeholder);
  if (!$('script').value.trim()){ $('script').value = $('script').placeholder; read(); }
  if (!parts.length) return setStatus($('scriptStatus'), 'Escribe el guion primero.', 'err');
  const old = scenes;
  scenes = parts.map((text, i) => ({ text, media: old[i] ? old[i].media : null, start:0, end:0, words:[], chunks:[] }));
  timed = false; stale = false; $('staleBanner').classList.remove('on');
  renderScenes();
  setStatus($('scriptStatus'), `✔ ${scenes.length} escenas creadas. Ahora ve a la pestaña 2 · Voz.`, 'ok');
  VL.showTab('voice');
};

function renderScenes(){
  const box = $('scenes'); box.innerHTML = '';
  if (!scenes.length){ box.innerHTML = '<div class="empty">Escribe tu guion y pulsa <b>Crear escenas</b>.</div>'; $('sceneInfo').textContent = ''; return; }
  scenes.forEach((s, i) => {
    const d = document.createElement('div'); d.className = 'card'; d.dataset.i = i;
    d.innerHTML = `<div class="card-h"><b>Escena ${i + 1}</b><span class="tm">${timed ? fmt(s.start) + ' – ' + fmt(s.end) : 'sin audio'}</span>
      <span style="flex:1"></span><button class="btn sm icon go" title="Ver desde aquí"><i data-lucide="play"></i></button><button class="btn sm icon del" title="Borrar escena"><i data-lucide="x"></i></button></div>
      <textarea class="x"></textarea>
      <div class="row" style="margin-top:6px"><label class="btn sm" style="margin:0"><i data-lucide="image-plus"></i> Imagen/video<input type="file" accept="image/*,video/*" hidden></label>
      <span class="muted mn" style="font-size:12px;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${s.media ? esc(s.media.name) : 'usa el fondo general'}</span>
      ${s.media ? '<button class="btn sm rm">Quitar</button>' : ''}</div>`;
    d.querySelector('.x').value = s.text;
    d.querySelector('.x').oninput = e => { s.text = e.target.value; if (timed){ stale = true; $('staleBanner').classList.add('on'); } };
    d.querySelector('input[type=file]').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try { if (s.media && s.media.type === 'video') s.media.el.pause(); s.media = await VL.loadMedia(f); renderScenes(); } catch (err){ toast(err.message, 'err'); }
    };
    const rm = d.querySelector('.rm'); if (rm) rm.onclick = () => { if (s.media.type === 'video') s.media.el.pause(); s.media = null; renderScenes(); };
    d.querySelector('.go').onclick = () => { if (timed){ seekTo(s.start); play(); } else toast('Primero genera la voz (pestaña 2).'); };
    d.querySelector('.del').onclick = () => {
      if (scenes.length === 1) return toast('Debe quedar al menos una escena.', 'err');
      scenes.splice(i, 1); if (timed){ stale = true; $('staleBanner').classList.add('on'); } renderScenes();
    };
    box.appendChild(d);
  });
  $('sceneInfo').textContent = `${scenes.length} escenas` + (timed ? ' · ' + fmt(narr.duration) : '');
  lastScene = -2;
}

/* ================= voz ================= */
async function tts(texts){
  if (location.protocol === 'file:') throw new Error('Para las voces abre la app con iniciar.bat.');
  const r = await fetch('/api/tts', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ texts, voice:S.voice, rate:S.rate, pitch:S.pitch }) });
  const j = await r.json(); if (!j.ok) throw new Error(j.error); return j.scenes;
}
$('testVoice').onclick = async () => {
  const st = $('voiceStatus'); $('testVoice').disabled = true; setStatus(st, 'Generando muestra…');
  try {
    const sample = (scenes[0] && scenes[0].text) || 'Hola, esta es mi voz para tus videos.';
    const [r] = await tts([sample.slice(0, 160)]);
    const a = new Audio(r.file); a.play(); setStatus(st, 'Reproduciendo muestra.', 'ok');
  } catch (e){ setStatus(st, '✖ ' + e.message, 'err'); }
  $('testVoice').disabled = false;
};

async function setTimeline(sources){
  /* sources: [{buffer|null, dur, words:[{w,t,d}]}] → arma un solo audio con pausas y tiempos globales */
  const gap = S.gap / 10, lead = .25, tail = .7;
  const sr = sources.find(s => s.buffer)?.buffer.sampleRate || 8000;
  let t = lead; const starts = [];
  sources.forEach(s => { starts.push(t); t += s.dur + gap; });
  const total = t - gap + tail;
  const out = new Float32Array(Math.ceil(total * sr));
  sources.forEach((s, i) => { if (s.buffer) out.set(s.buffer.getChannelData(0), Math.floor(starts[i] * sr)); });
  scenes.forEach((sc, i) => {
    sc.start = i === 0 ? 0 : starts[i] - gap / 2;
    sc.end = i === scenes.length - 1 ? total : starts[i + 1] - gap / 2;
    sc.words = sources[i].words.map(w => ({ w:w.w, t:w.t + starts[i], d:w.d }));
  });
  if (narr.src) URL.revokeObjectURL(narr.src);
  narr.src = URL.createObjectURL(VL.encodeWav(out, sr));
  await new Promise(r => { narr.onloadedmetadata = r; narr.load(); });
  timed = true; stale = false; $('staleBanner').classList.remove('on');
  buildChunks(); renderScenes();
}

/* La voz devuelve palabras sin puntuación: recupera signos, acentos y mayúsculas del guion original */
function attachPunct(text, words){
  const low = text.toLowerCase(); let pos = 0;
  return words.map(w => {
    const i = low.indexOf(w.w.toLowerCase(), pos); if (i < 0) return w;
    let e = i + w.w.length, tail = '', b = i - 1, head = '';
    while (e < text.length && /[.,!?;:…»”"')\]]/.test(text[e])) tail += text[e++];
    while (b >= pos && /[¡¿«“"(\[]/.test(text[b])) head = text[b--] + head;
    pos = e; return { ...w, w: head + text.slice(i, i + w.w.length) + tail };
  });
}

$('genVoice').onclick = async () => {
  if (!scenes.length) $('makeScenes').click();
  if (!scenes.length) return;
  const st = $('voiceStatus'), btn = $('genVoice'); btn.disabled = true;
  setStatus(st, `Generando voz para ${scenes.length} escenas…`);
  try {
    const res = await tts(scenes.map(s => s.text));
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const bufs = await Promise.all(res.map(async r => ac.decodeAudioData(await (await fetch(r.file)).arrayBuffer())));
    ac.close();
    await setTimeline(bufs.map((b, i) => ({ buffer:b, dur:b.duration, words:attachPunct(scenes[i].text, res[i].words) })));
    setStatus(st, `✔ Voz lista (${fmt(narr.duration)}). Dale play para ver el video.`, 'ok');
    toast('Voz generada. ¡Mira la vista previa!', 'ok');
  } catch (e){ setStatus(st, '✖ ' + e.message, 'err'); }
  btn.disabled = false;
};

$('noVoice').onclick = async () => {
  if (!scenes.length) $('makeScenes').click();
  if (!scenes.length) return;
  const src = scenes.map(s => {
    const ws = s.text.split(/\s+/).filter(Boolean), dur = Math.max(2.2, ws.length * .38 + .6);
    const totalChars = ws.reduce((a, w) => a + w.length + 1, 0); let acc = .15;
    const words = ws.map(w => { const d = (w.length + 1) / totalChars * (dur - .3); const o = { w, t:acc, d }; acc += d; return o; });
    return { buffer:null, dur, words };
  });
  await setTimeline(src);
  setStatus($('voiceStatus'), `✔ Video sin voz listo (${fmt(narr.duration)}). Agrega música si quieres.`, 'ok');
};

/* música */
$('musicFile').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  if (music.src) URL.revokeObjectURL(music.src);
  music.src = URL.createObjectURL(f); music.load(); $('musicName').textContent = f.name;
};
$('musicClear').onclick = () => { music.pause(); music.removeAttribute('src'); music.load(); $('musicName').textContent = ''; $('musicFile').value = ''; };

/* fondo general */
$('bgFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { if (bg && bg.type === 'video') bg.el.pause(); bg = await VL.loadMedia(f); $('bgName').textContent = bg.name; } catch (err){ toast(err.message, 'err'); }
};
$('bgClear').onclick = () => { if (bg && bg.type === 'video') bg.el.pause(); bg = null; $('bgFile').value = ''; $('bgName').textContent = ''; };

/* ================= subtítulos: grupos de palabras ================= */
function buildChunks(){
  const n = +S.chunk;
  scenes.forEach(sc => {
    const ch = []; let cur = [];
    sc.words.forEach((w, i) => {
      cur.push(w);
      if (cur.length >= n || /[.,!?;:…]$/.test(w.w) || i === sc.words.length - 1){ ch.push(cur); cur = []; }
    });
    sc.chunks = ch.map((ws, i) => ({ words:ws, start: i === 0 ? Math.min(ws[0].t, sc.start + .05) : ws[0].t }));
    sc.chunks.forEach((c, i) => c.end = i < sc.chunks.length - 1 ? sc.chunks[i + 1].start : sc.end);
  });
}

/* ================= reproducción ================= */
const hasMusic = () => !!music.getAttribute('src');
function play(){
  if (!timed) return toast('Primero genera la voz (pestaña 2) o crea el video sin voz.', 'err');
  mixer.add(narr, 1); if (hasMusic()) mixer.add(music, S.musicVol / 100);
  narr.play();
}
function pause(){ narr.pause(); }
function seekTo(t){ narr.currentTime = t; if (hasMusic() && music.duration) music.currentTime = t % music.duration; }
narr.onplay = () => { VL.setPlayIcon($('playBtn'), true); if (hasMusic()){ if (music.duration) music.currentTime = narr.currentTime % music.duration; music.play(); } };
narr.onpause = () => { VL.setPlayIcon($('playBtn'), false); music.pause(); allVideos().forEach(v => v.pause()); };
$('playBtn').onclick = () => narr.paused ? play() : pause();
strip.onclick = e => { if (timed && !exporting) seekTo(VL.stripSeek(strip, narr.duration, e)); };
document.addEventListener('keydown', e => {
  if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !exporting){ e.preventDefault(); narr.paused ? play() : pause(); }
});
const allVideos = () => [bg, ...scenes.map(s => s.media)].filter(m => m && m.type === 'video').map(m => m.el);

/* ================= dibujo ================= */
const K = () => Math.min(W, H) / 1080;
function sceneAt(t){ for (let i = scenes.length - 1; i >= 0; i--) if (t >= scenes[i].start) return i; return 0; }

function drawSceneBg(i, t){
  const sc = scenes[i], m = (sc && sc.media) || bg;
  if (m && VL.mediaReady(m)){
    if (m.type === 'video'){
      const local = Math.max(0, t - (sc && sc.media ? sc.start : 0)), want = m.el.duration ? local % m.el.duration : 0;
      if (Math.abs(m.el.currentTime - want) > .4) m.el.currentTime = want;
      if (!narr.paused && m.el.paused) m.el.play();
      VL.drawCover(ctx, m, W, H);
    } else {
      const prog = sc ? clamp((t - sc.start) / Math.max(1, sc.end - sc.start)) : 0, dir = i % 2 ? -1 : 1;
      const z = S.kenburns ? (dir > 0 ? 1.02 + .12 * prog : 1.14 - .12 * prog) : 1;
      VL.drawCover(ctx, m, W, H, z, S.kenburns ? dir * (prog - .5) * .8 : 0, 0);
    }
  } else {
    VL.gradientBg(ctx, W, H, t + i * 3, i % 2 ? S.bg2 : S.bg1, i % 2 ? S.bg1 : S.bg2);
  }
}

function drawBackground(t){
  const i = sceneAt(t), TR = S.transDur / 10, sc = scenes[i];
  const p = sc && i > 0 && S.trans !== 'none' ? ease.inOut((t - sc.start) / TR) : 1;
  if (p < 1) drawSceneBg(i - 1, t);
  ctx.save();
  if (p < 1){
    if (S.trans === 'fade') ctx.globalAlpha = p;
    if (S.trans === 'slide') ctx.translate((1 - p) * W, 0);
    if (S.trans === 'zoom'){ ctx.globalAlpha = p; const s = 1.25 - .25 * p; ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2); }
    if (S.trans === 'blur'){ ctx.globalAlpha = p; ctx.filter = `blur(${((1 - p) * 30).toFixed(1)}px)`; }
  }
  drawSceneBg(i, t);
  ctx.restore();
  // pausa videos que no se ven
  const visible = new Set([scenes[i] && scenes[i].media, p < 1 && scenes[i - 1] && scenes[i - 1].media].filter(Boolean).map(m => m.el));
  if (!(scenes[i] && scenes[i].media) || (p < 1 && !(scenes[i - 1] && scenes[i - 1].media))) if (bg && bg.type === 'video') visible.add(bg.el);
  allVideos().forEach(v => { if (!visible.has(v) && !v.paused) v.pause(); });
}

function drawCaptions(t){
  if (S.capStyle === 'none' || !timed) return;
  const sc = scenes[sceneAt(t)]; if (!sc || !sc.words.length) return;
  const k = K(), size = S.capSize * k;
  let words, start, end;
  if (S.capStyle === 'phrase'){ words = sc.words; start = sc.start; end = sc.end; }
  else {
    const c = [...sc.chunks].reverse().find(c => t >= c.start) || sc.chunks[0]; if (!c) return;
    words = c.words; start = c.start; end = c.end;
  }
  const up = s => S.capUpper ? s.toUpperCase() : s;
  ctx.save();
  ctx.font = S.capFont.replace('{s}', Math.round(size)); ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const space = ctx.measureText(' ').width * 1.3, maxW = W * .84, lh = size * 1.2;
  const rows = [[]]; let rw = 0;
  words.forEach(w => { const ww = ctx.measureText(up(w.w)).width; if (rw + ww > maxW && rows[rows.length - 1].length){ rows.push([]); rw = 0; } rows[rows.length - 1].push({ ...w, ww }); rw += ww + space; });
  const blockH = rows.length * lh;
  const cy = S.capPos === 'lower' ? H * .74 : S.capPos === 'upper' ? H * .3 : H * .5;
  const age = t - start, fadeOut = clamp((end - t) / .12 + (S.capStyle === 'phrase' ? 0 : 1));
  const pop = S.capStyle === 'phrase' ? ease.out(age / .35) : ease.back(age / .28);
  ctx.globalAlpha = clamp(age / .12) * clamp(S.capStyle === 'phrase' ? (end - t) / .25 : 1) * fadeOut;
  ctx.translate(W / 2, cy); ctx.scale(.75 + .25 * pop, .75 + .25 * pop); ctx.translate(-W / 2, -cy);
  rows.forEach((row, r) => {
    const tw = row.reduce((a, w) => a + w.ww, 0) + space * (row.length - 1);
    let x = W / 2 - tw / 2; const y = cy - blockH / 2 + lh * r + lh / 2;
    row.forEach(w => {
      const active = t >= w.t && t < w.t + Math.max(w.d, .12) + .08;
      const txt = up(w.w);
      if (S.capStyle === 'box' && active){ ctx.fillStyle = S.capBox; VL.roundRect(ctx, x - size * .14, y - size * .62, w.ww + size * .28, size * 1.2, size * .18); ctx.fill(); }
      ctx.save();
      if (active && S.capStyle !== 'box'){ const s = 1.08; ctx.translate(x + w.ww / 2, y); ctx.scale(s, s); ctx.translate(-(x + w.ww / 2), -y); }
      if (S.capStroke){ ctx.lineWidth = size * .16; ctx.strokeStyle = 'rgba(0,0,0,.9)'; ctx.strokeText(txt, x, y); }
      else VL.shadow(ctx, true, k);
      const said = t >= w.t;
      ctx.fillStyle = active && S.capStyle !== 'box' ? S.capHl : (S.capStyle === 'phrase' && !said ? 'rgba(255,255,255,.55)' : S.capColor);
      ctx.fillText(txt, x, y);
      ctx.restore();
      x += w.ww + space;
    });
  });
  ctx.restore();
}

function drawHook(t){
  if (!S.hook) return;
  const k = K(), size = Math.round(52 * k);
  ctx.save(); ctx.font = `900 ${size}px Montserrat, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const rows = VL.wrap(ctx, S.hook.toUpperCase(), W * .78), lh = size * 1.25;
  const pad = size * .5, bw = Math.max(...rows.map(r => ctx.measureText(r).width)) + pad * 2, bh = rows.length * lh + pad;
  const y0 = (H > W ? H * .1 : H * .07), p = ease.back(t / .5);
  ctx.globalAlpha = clamp(t / .3);
  ctx.translate(W / 2, y0 + bh / 2); ctx.scale(p, p); ctx.rotate(-.015); ctx.translate(-W / 2, -(y0 + bh / 2));
  VL.shadow(ctx, true, k); ctx.fillStyle = S.hookBg; VL.roundRect(ctx, W / 2 - bw / 2, y0, bw, bh, size * .3); ctx.fill();
  VL.shadow(ctx, false); ctx.fillStyle = '#fff';
  rows.forEach((r, i) => ctx.fillText(r, W / 2, y0 + pad / 2 + lh * i + lh / 2));
  ctx.restore();
}

function drawFooter(t){
  const k = K(), d = narr.duration;
  if (S.handle){
    ctx.save(); ctx.globalAlpha = .9; VL.shadow(ctx, true, k * .6); ctx.font = `700 ${Math.round(34 * k)}px Montserrat, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#fff'; ctx.fillText(S.handle, W / 2, H - (H > W ? 150 : 60) * k); ctx.restore();
  }
  if (S.progress && timed && isFinite(d)){
    const h = 10 * k; ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(0, H - h, W, h);
    ctx.fillStyle = S.capHl; ctx.fillRect(0, H - h, W * clamp(t / d), h);
  }
}

function drawEmpty(){
  const k = K(); ctx.save(); ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(54 * k)}px Montserrat, sans-serif`; ctx.fillText(scenes.length ? 'Genera la voz para ver tu video' : 'Escribe tu guion', W / 2, H / 2 - 30 * k);
  ctx.font = `500 ${Math.round(30 * k)}px Montserrat, sans-serif`; ctx.globalAlpha = .7;
  ctx.fillText(scenes.length ? 'Pestaña 2 · Voz' : 'Pestaña 1 · Guion → Crear escenas', W / 2, H / 2 + 40 * k); ctx.restore();
}

function draw(t){
  ctx.save(); VL.shadow(ctx, false); ctx.globalAlpha = 1; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); ctx.restore();
  drawBackground(t);
  ctx.fillStyle = `rgba(0,0,0,${S.dim / 100})`; ctx.fillRect(0, 0, W, H);
  if (S.particles) VL.particles(ctx, W, H, t, '#ffffff');
  if (!timed){ drawEmpty(); return; }
  drawCaptions(t); drawHook(t); drawFooter(t);
}

/* ================= bucle ================= */
function loop(){
  const t = narr.currentTime || 0, d = narr.duration;
  if (hasMusic() && isFinite(d)) mixer.gain(music, (S.musicVol / 100) * clamp((d - t) / 2));
  draw(t);
  $('timeLbl').textContent = fmt(t) + ' / ' + fmt(timed ? d : 0);
  const cur = timed ? sceneAt(t) : -1;
  VL.drawStrip(strip, timed ? scenes.map((s, i) => ({ start:s.start, end:s.end, label:`${i + 1}. ${s.text}`, active:i === cur })) : [], t, timed ? d : NaN);
  if (cur !== lastScene){
    document.querySelectorAll('#scenes .card.cur').forEach(el => el.classList.remove('cur'));
    const el = document.querySelector(`#scenes .card[data-i="${cur}"]`);
    if (el){ el.classList.add('cur'); if (!narr.paused) el.scrollIntoView({ block:'nearest', behavior:'smooth' }); }
    lastScene = cur;
  }
  if (exporting && isFinite(d)){ $('exportBar').style.width = (t / d * 100) + '%'; $('exportTxt').textContent = `Grabando ${Math.round(t / d * 100)}%`; }
  requestAnimationFrame(loop);
}

/* ================= exportar ================= */
function lockUI(on){ document.querySelectorAll('.side button, .side input, .side select, .side textarea, #format, #exportBtn, #playBtn').forEach(el => el.disabled = on); $('exportBox').classList.toggle('on', on); }
$('exportBtn').onclick = async () => {
  if (!timed) return toast('Primero genera la voz (pestaña 2) o crea el video sin voz.', 'err');
  if (stale && !confirm('Cambiaste textos y la voz no está actualizada. ¿Crear el video igual?')) return;
  mixer.add(narr, 1); if (hasMusic()) mixer.add(music, S.musicVol / 100);
  await document.fonts.ready;
  try {
    lockUI(true); $('exportBar').style.width = '0';
    exporting = VL.record({ canvas:cv, mixer, media:narr, bitrate:+S.quality,
      onStart: m => toast('Grabando en ' + (m.includes('mp4') ? 'MP4' : 'WebM') + '. No cambies de pestaña.'),
      onDone: (blob, ext) => {
        exporting = null; lockUI(false);
        const f = VL.FORMATS[S.format], base = VL.safeName(S.hook || scenes[0].text.slice(0, 40)) || 'video';
        const name = `${base} (${f.w}x${f.h}).${ext}`; VL.download(blob, name); toast('✔ ¡Video listo! ' + name, 'ok');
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
document.querySelectorAll('.side input, .side select, .side textarea, #format').forEach(el => el.addEventListener('input', read));
read();
loadVoices();
document.fonts.ready.then(() => requestAnimationFrame(loop));
})();
