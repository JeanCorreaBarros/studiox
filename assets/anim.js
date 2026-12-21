/* StudioX · Video Animación: referencias virales → guía de estilo → guion → voz (edge-tts) → HyperFrames */
(() => {
const { $, esc, toast, clamp } = VL;
const STORE = 'sx_anim_v1';
let S = { project:null, name:'Mi video animado', format:'vertical', refs:[], refStyle:null, scenes:[], voice:null, voiceUrl:null,
          duration:0, music:null, stale:false, wpm:165 };
let peaks = null, curScene = -1;
const preview = new SX.Preview($('screen'));
const tl = new SX.Timeline($('tl'), { onSeek: t => preview.seek(t), onSelect: (ti, ii) => { if (ti === 0 && ii != null) selectScene(ii, false); } });

/* ---------------- controles de estilo ---------------- */
const SIDS = ['visual','transition','bg','bg2','accent','accent2','trans_dur','beat','energy','dim','particles','progress',
  'hook','handle','hookBg','musicVol','voice','rate','pitch','gap','script'];
function ui(){
  const o = {}; for (const id of SIDS){ const el = $(id); o[id] = el.type === 'checkbox' ? el.checked : el.value; }
  const lab = { rate: `${o.rate > 0 ? '+' : ''}${o.rate}%`, pitch: `${o.pitch > 0 ? '+' : ''}${o.pitch} Hz`, gap: (o.gap / 100).toFixed(2) + ' s',
    trans_dur: (o.trans_dur / 100).toFixed(2) + ' s', beat: (o.beat / 10).toFixed(1) + ' s', energy: o.energy + '%', dim: o.dim + '%', musicVol: o.musicVol + '%' };
  for (const [k, v] of Object.entries(lab)) $(k + 'V').textContent = v;
  return o;
}
const cap = new SX.Captions($('capPanel'), { defaults:{ capStyle:'tiktok', capAnim:'pop', capHi:'escala', chunk:2, capY:50, capSize:86, highlight:'#ff2d3d', accent:'#ffe14d' },
  onChange: () => { drawTimeline(); rebuild(); } });
function save(){ localStorage.setItem(STORE, JSON.stringify({ ...S, ui: ui(), cap: cap.get() })); }
function restore(){
  try { const d = JSON.parse(localStorage.getItem(STORE) || 'null'); if (!d) return;
    const u = d.ui || {}, c = d.cap; delete d.ui; delete d.cap; Object.assign(S, d); if (c) cap.set(c);
    for (const [id, v] of Object.entries(u)){ const el = $(id); if (!el || id === 'voice') continue; if (el.type === 'checkbox') el.checked = v; else el.value = v; }
    S._voice = u.voice;
  } catch {}
}
async function ensureProject(){ if (!S.project) S.project = (await VL.api('/api/project/new', { kind:'anim' })).project; return S.project; }

/* ---------------- 1. referencias ---------------- */
SX.dropzone($('refDrop'), { accept:'video/*', multiple:true, onFiles: async files => {
  files = files.filter(f => f.type.startsWith('video')).slice(0, 6);
  if (!files.length) return toast('Elige archivos de video.', 'err');
  const box = SX.jobBox($('refJobs'), `Analizando ${files.length} referencia${files.length > 1 ? 's' : ''}`);
  try {
    await ensureProject();
    const ups = [];
    for (let i = 0; i < files.length; i++){
      const up = await VL.upload(files[i], p => box.set((i + p) / files.length * .25, `Subiendo ${i + 1}/${files.length}… ${Math.round(p * 100)}%`));
      ups.push(up.id);
    }
    const { job } = await VL.api('/api/reference/analyze', { project:S.project, uploads:ups, whisper:$('refWhisper').checked });
    const res = await VL.waitJob(job, (p, m) => box.set(.25 + p * .75, m));
    box.done();
    S.refs = res.profiles.map((p, i) => ({ ...p, name:files[i].name })); S.refStyle = res.style;
    renderRefs(); applyStyle(); save();
    toast('✔ Estilo aplicado. Ahora escribe tu guion.', 'ok');
  } catch (e){ box.fail(e.message); toast(e.message, 'err'); }
} });
const PACE = { rapido:'Rápido', medio:'Medio', lento:'Lento' };
function renderRefs(){
  $('refCards').innerHTML = S.refs.map(r => `<div class="refcard"><img src="${r.thumbs[0] || ''}" alt="">
    <div><b>${esc(r.name || 'Referencia')}</b><div>${r.duration}s · ${r.width}×${r.height} · ${r.cuts} cortes (${r.cuts_per_min}/min)</div>
    <div>Plano medio: ${r.shot}s${r.wpm ? ` · voz ${r.wpm} pal/min` : ''}</div>
    <div class="swatches">${r.palette.slice(0, 6).map(c => `<span style="background:${c.hex}" title="${c.hex}"></span>`).join('')}</div>
    <div class="thumbs">${r.thumbs.slice(1).map(t => `<img src="${t}" alt="">`).join('')}</div></div></div>`).join('');
  const s = S.refStyle;
  $('styleBox').innerHTML = !s ? '' : `<div class="stylebox"><b>Guía de estilo combinada</b>
    <div class="swatches">${s.palette.map(c => `<span style="background:${c}" title="${c}"></span>`).join('')}</div>
    <div class="kv"><span>Ritmo: <b>${PACE[s.pace]}</b></span><span>Plano: <b>${s.shot}s</b></span>
    <span>Transición: <b>${s.transition}</b></span><span>Formato: <b>${VL.FORMATS[s.format].name.split('(')[0]}</b></span>
    <span>Voz: <b>${s.wpm ? s.wpm + ' pal/min' : '—'}</b></span><span>Velocidad voz: <b>${s.rate}</b></span></div>
    <button class="btn sec sm" style="margin-top:10px;width:100%" id="reapply"><i data-lucide="rotate-ccw"></i> Volver a aplicar este estilo</button></div>`;
  if (s) $('reapply').onclick = () => { applyStyle(); toast('Estilo aplicado.', 'ok'); };
  $('panelInfo').textContent = S.refs.length ? `${S.refs.length} ref.` : '';
}
function applyStyle(){
  const s = S.refStyle; if (!s) return;
  const set = (id, v) => { if (v != null) $(id).value = v; };
  set('bg', s.colors.bg); set('bg2', s.colors.bg2); set('accent', s.colors.accent); set('accent2', s.colors.accent2);
  set('hookBg', s.colors.accent);
  set('transition', s.transition); set('trans_dur', Math.round(s.trans_dur * 100)); set('beat', Math.round(s.beat * 10));
  set('energy', Math.round(s.energy * 100)); set('dim', Math.round(s.dim * 100)); cap.set({ chunk:s.chunk, highlight:s.colors.highlight, text:s.colors.text });
  set('rate', parseInt(s.rate)); if (s.wpm) S.wpm = s.wpm;
  if (s.format !== S.format){ S.format = s.format; $('format').value = s.format; updateMeta(); }
  ui(); rebuild();
}

/* ---------------- 2. guion y escenas ---------------- */
$('splitBtn').onclick = () => {
  const parts = $('script').value.split(/\n+/).map(s => s.trim()).filter(Boolean);
  if (!parts.length) return toast('Escribe tu guion primero.', 'err');
  if (parts.length > 40) return toast('Máximo 40 escenas.', 'err');
  const old = S.scenes;
  S.scenes = parts.map((text, i) => ({ text, media: old[i] ? old[i].media : null }));
  S.voice = null; S.voiceUrl = null; peaks = null; timeWithoutVoice(); renderScenes(); drawTimeline(); rebuild();
  toast(`${parts.length} escenas creadas. Ahora genera la voz.`, 'ok');
};
function renderScenes(){
  $('sceneCount').textContent = S.scenes.length ? `(${S.scenes.length})` : '';
  if (!S.scenes.length){ $('sceneList').innerHTML = '<div class="empty">Escribe tu guion y pulsa “Crear escenas”.</div>'; return; }
  $('sceneList').innerHTML = S.scenes.map((sc, i) => `<div class="scard ${i === curScene ? 'cur' : ''}" data-i="${i}">
    <div class="h"><b>Escena ${i + 1}</b><span>${sc.end != null ? (sc.end - sc.start).toFixed(1) + ' s' : ''}</span><span style="flex:1"></span>
      ${sc.media ? `<img class="media-th" src="${sc.media.thumb || sc.media.url}" alt="">` : ''}
      <button class="btn sm med" title="Imagen o video para esta escena">${sc.media ? 'Cambiar' : '<i data-lucide="image-plus"></i> Imagen/video'}</button>
      ${sc.media ? '<button class="btn sm icon rmm" title="Quitar"><i data-lucide="x"></i></button>' : ''}</div>
    <textarea class="tx">${esc(sc.text)}</textarea></div>`).join('');
  $('sceneList').querySelectorAll('.scard').forEach(card => {
    const i = +card.dataset.i, sc = S.scenes[i];
    card.querySelector('.tx').onchange = e => { sc.text = e.target.value.trim(); markStale(); };
    card.querySelector('.tx').onfocus = () => selectScene(i, true);
    card.querySelector('.med').onclick = () => pickMedia(i);
    const rm = card.querySelector('.rmm'); if (rm) rm.onclick = () => { sc.media = null; renderScenes(); drawTimeline(); rebuild(); };
  });
}
function markStale(){
  if (S.voice && !S.stale){ S.stale = true; toast('Cambiaste el texto: vuelve a generar la voz para actualizarla.'); }
  if (!S.voice) timeWithoutVoice();
  S.scenes.forEach(sc => { if (!sc.words || sc.words.map(w => w.w).join(' ') !== sc.text) sc.words = spread(sc.text, sc.start, sc.end); });
  drawTimeline(); rebuild();
}
function spread(text, a, b){
  const toks = text.split(/\s+/).filter(Boolean), span = Math.max(.4, b - a - .3);
  return toks.map((w, i) => ({ w, t:+(a + .15 + span * i / toks.length).toFixed(3), d:+(span / toks.length).toFixed(3) }));
}
function timeWithoutVoice(){
  let t = .3;
  S.scenes.forEach(sc => {
    const n = sc.text.split(/\s+/).filter(Boolean).length, d = Math.max(1.6, n / (S.wpm / 60) + .5);
    sc.start = t === .3 ? 0 : t; sc.end = t + d; sc.words = spread(sc.text, t, t + d); t += d;
  });
  if (S.scenes.length) S.scenes[S.scenes.length - 1].end += .6;
  S.duration = S.scenes.length ? S.scenes[S.scenes.length - 1].end : 0;
}
function pickMedia(i){
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*,video/*';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    await ensureProject();
    const kind = f.type.startsWith('image') ? 'image' : 'video', sc = S.scenes[i];
    const len = sc.end != null ? Math.max(1, sc.end - sc.start + 1) : 8;
    try {
      const { res } = await SX.uploadAndRun(f, $('sceneList'), `Escena ${i + 1}: ${f.name}`, up =>
        VL.api('/api/project/asset', { project:S.project, upload:up.id, kind, format:S.format, start:0, end:kind === 'video' ? len : null }));
      sc.media = res; renderScenes(); drawTimeline(); rebuild();
    } catch (e){ toast(e.message, 'err'); }
  };
  inp.click();
}
function selectScene(i, seek){
  curScene = i;
  document.querySelectorAll('#sceneList .scard').forEach(c => c.classList.toggle('cur', +c.dataset.i === i));
  if (seek && S.scenes[i] && S.scenes[i].start != null) preview.seek(S.scenes[i].start + .05);
}
$('aPrev').onclick = () => { if (!S.scenes.length) return; selectScene(Math.max(0, sceneAt(preview.t) - 1), true); };
$('aNext').onclick = () => { if (!S.scenes.length) return; selectScene(Math.min(S.scenes.length - 1, sceneAt(preview.t) + 1), true); };
$('aEdit').onclick = () => { SX.showTool('script'); const c = document.querySelector(`#sceneList .scard[data-i="${Math.max(0, curScene)}"] textarea`); if (c) c.focus(); };
$('aRebuild').onclick = () => rebuild(true);
const sceneAt = t => { const i = S.scenes.findIndex(s => t >= s.start && t < s.end); return i < 0 ? S.scenes.length - 1 : i; };

/* ---------------- 3. voz ---------------- */
async function loadVoices(){
  try {
    const { voices } = await VL.api('/api/voices');
    const names = { 'es-MX':'México', 'es-ES':'España', 'es-AR':'Argentina', 'es-CO':'Colombia', 'es-US':'EE. UU. (español)', 'es-CL':'Chile', 'es-PE':'Perú', 'es-VE':'Venezuela', 'en-US':'Inglés EE. UU.', 'en-GB':'Inglés RU', 'pt-BR':'Portugués Brasil' };
    $('voice').innerHTML = voices.map(v => `<option value="${v.id}">${v.id.split('-')[2].replace('Neural', '').replace('Multilingual', ' (multilingüe)')} · ${names[v.locale] || v.locale} · ${v.gender === 'Female' ? 'mujer' : 'hombre'}</option>`).join('');
    $('voice').value = S._voice || 'es-MX-JorgeNeural';
  } catch { $('voice').innerHTML = '<option value="es-MX-JorgeNeural">Jorge · México</option>'; }
}
$('voiceBtn').onclick = async () => {
  const texts = S.scenes.map(s => s.text).filter(Boolean);
  if (!texts.length){ SX.showTool('script'); return toast('Primero escribe el guion y crea las escenas.', 'err'); }
  const o = ui(), box = SX.jobBox($('voiceJobs'), 'Generando voz');
  try {
    await ensureProject();
    S.scenes = S.scenes.filter(s => s.text);
    const { job } = await VL.api('/api/anim/voice', { project:S.project, texts, voice:o.voice, rate:`${o.rate >= 0 ? '+' : ''}${o.rate}%`, pitch:`${o.pitch >= 0 ? '+' : ''}${o.pitch}Hz`, gap:o.gap / 100 });
    const res = await VL.waitJob(job, (p, m) => box.set(p, m));
    box.done();
    res.scenes.forEach((r, i) => Object.assign(S.scenes[i], r));
    S.voice = res.voice; S.voiceUrl = res.url; S.duration = res.duration; S.stale = false;
    await loadPeaks(); renderScenes(); drawTimeline(); await rebuild(true, true);
    toast('✔ Voz lista. Mira la vista previa antes de exportar.', 'ok');
  } catch (e){ box.fail(e.message); toast(e.message, 'err'); }
};
$('noVoiceBtn').onclick = () => {
  if (!S.scenes.length){ SX.showTool('script'); return toast('Primero crea las escenas.', 'err'); }
  S.voice = null; S.voiceUrl = null; peaks = null; S.stale = false; timeWithoutVoice(); renderScenes(); drawTimeline(); rebuild(true, true);
};
SX.dropzone($('myVoiceDrop'), { accept:'audio/*,video/*', onFiles: async ([f]) => {
  const box = SX.jobBox($('voiceJobs'), f.name);
  try {
    await ensureProject();
    const up = await VL.upload(f, p => box.set(p * .2, `Subiendo… ${Math.round(p * 100)}%`));
    const a = await VL.api('/api/project/asset', { project:S.project, upload:up.id, kind:'audio' });
    const asset = await VL.waitJob(a.job, (p, m) => box.set(.2 + p * .15, m));
    const t = await VL.api('/api/whisper/transcribe', { upload:up.id, model:$('model').value, language:$('lang').value });
    const tr = await VL.waitJob(t.job, (p, m) => box.set(.35 + p * .65, m));
    box.done();
    if (!tr.segments.length) throw new Error('Whisper no encontró voz en tu grabación.');
    const segs = tr.segments;
    S.scenes = segs.map((s, i) => ({ text:s.text, words:s.words, start: i ? segs[i].start - .05 : 0,
      end: i < segs.length - 1 ? segs[i + 1].start - .05 : asset.duration, media:(S.scenes[i] || {}).media || null }));
    $('script').value = segs.map(s => s.text).join('\n');
    S.voice = asset.src; S.voiceUrl = asset.url; S.duration = asset.duration; S.stale = false;
    await loadPeaks(); renderScenes(); drawTimeline(); await rebuild(true, true);
    toast(`✔ Tu voz se dividió en ${segs.length} escenas con subtítulos.`, 'ok');
  } catch (e){ box.fail(e.message); toast(e.message, 'err'); }
} });
async function loadPeaks(){
  peaks = null; if (!S.voiceUrl) return;
  try {
    const buf = await (await fetch(S.voiceUrl)).arrayBuffer();
    const ac = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100);
    const ab = await ac.decodeAudioData(buf), d = ab.getChannelData(0), step = Math.floor(ab.sampleRate / 40), out = [];
    let top = 0;
    for (let i = 0; i + step <= d.length; i += step){ let m = 0; for (let j = i; j < i + step; j += 4) m = Math.max(m, Math.abs(d[j])); out.push(m); top = Math.max(top, m); }
    peaks = out.map(v => v / (top || 1));
  } catch {}
}

/* ---------------- música ---------------- */
SX.dropzone($('musicDrop'), { accept:'audio/*', onFiles: async ([f]) => {
  try {
    await ensureProject();
    const { res } = await SX.uploadAndRun(f, $('pane-sound'), f.name, up => VL.api('/api/project/asset', { project:S.project, upload:up.id, kind:'audio' }));
    S.music = { src:res.src, duration:res.duration, name:f.name }; $('musicName').textContent = f.name; drawTimeline(); rebuild();
  } catch (e){ toast(e.message, 'err'); }
} });
$('musicClear').onclick = () => { S.music = null; $('musicName').textContent = 'Sin música'; drawTimeline(); rebuild(); };

/* ---------------- línea de tiempo ---------------- */
const SCENE_COLORS = ['#3d5fc4', '#7b3fb8', '#2f8f83', '#b0463f', '#a8782a', '#3c7fb0'];
function drawTimeline(){
  const D = S.duration || 0;
  const scenes = S.scenes.filter(s => s.end != null).map((s, i) => ({ start:s.start, end:s.end, label:`${i + 1}. ${s.text}`, color:SCENE_COLORS[i % SCENE_COLORS.length],
    film: s.media && s.media.thumb ? null : null }));
  const words = [];
  S.scenes.forEach(s => { const ws = s.words || [], n = cap.get().chunk || 2;
    for (let i = 0; i < ws.length; i += n){ const g = ws.slice(i, i + n), last = g[g.length - 1]; words.push({ start:g[0].t, end:last.t + last.d, label:g.map(w => w.w).join(' '), color:'#7d3cb5' }); } });
  const tracks = [{ kind:'scene', icon:'🎬', items:scenes }, { kind:'text', icon:'🔤', items:words }];
  if (S.voice) tracks.push({ kind:'audio', icon:'🎙', items:[{ start:0, end:D, label:S.stale ? 'Voz (desactualizada)' : 'Voz', color:S.stale ? '#6b5a1e' : '#16695f',
    peaks: peaks ? { data:peaks, rate:40 } : null, srcStart:0, wave:'rgba(160,255,230,.85)' }] });
  if (S.music) tracks.push({ kind:'fx', icon:'🎵', items:[{ start:0, end:D, label:S.music.name, color:'#2e7d32' }] });
  tl.set(tracks, D);
  $('tdur').textContent = '/ ' + VL.tc(D);
}

/* ---------------- composición y vista previa ---------------- */
function config(){
  const o = ui();
  return { project:S.project, format:S.format, duration:S.duration, voice:S.voice, hook:o.hook, handle:o.handle,
    music: S.music ? { ...S.music, volume:o.musicVol / 100 } : null,
    scenes: S.scenes.map(s => ({ text:s.text, start:s.start, end:s.end, words:s.words || [], media: s.media ? { src:s.media.src, type:s.media.type } : null })),
    style:{ visual:o.visual, transition:o.transition, bg:o.bg, bg2:o.bg2, accent:o.accent, accent2:o.accent2, trans_dur:o.trans_dur / 100,
      beat:o.beat / 10, energy:o.energy / 100, dim:o.dim / 100, particles:o.particles, progress:o.progress, hookBg:o.hookBg,
      ...cap.get(), accent:o.accent } };
}
let building = null;
async function build(play){
  save();
  if (!S.scenes.length || !S.duration) return false;
  await ensureProject();
  $('buildState').textContent = 'Actualizando vista previa…';
  try {
    const r = await VL.api('/api/anim/build', { config:config() });
    $('empty').style.display = 'none';
    preview.load(r.url, play); $('buildState').textContent = 'Vista previa al día'; return true;
  } catch (e){ $('buildState').textContent = ''; toast(e.message, 'err'); return false; }
}
const rebuildLater = SX.debounce(() => build(), 500);
function rebuild(now, play){ if (now) return build(play); rebuildLater(); }
document.querySelectorAll('#pane-style input, #pane-style select, #pane-text input, #pane-text select, #pane-sound input').forEach(el =>
  el.addEventListener('input', () => { ui(); if (el.id === 'chunk') drawTimeline(); rebuild(); }));
document.querySelectorAll('#pane-voice input, #pane-voice select, #script').forEach(el => el.addEventListener('input', () => { ui(); save(); }));

/* transporte */
preview.on(m => {
  $('tc').textContent = VL.tc(m.t); VL.setPlayIcon($('bPlay'), m.playing);
  tl.setTime(m.t, m.playing);
  const i = sceneAt(m.t); if (i !== curScene && m.playing) selectScene(i, false);
});
$('bPlay').onclick = () => preview.toggle();
$('bStart').onclick = () => preview.seek(0);
$('bEnd').onclick = () => preview.seek(S.duration);
$('bBack').onclick = () => preview.seek(preview.t - 5);
$('bFwd').onclick = () => preview.seek(preview.t + 5);
$('zoom').oninput = e => tl.zoom(+e.target.value);
$('aFit').onclick = () => { tl.fit(); $('zoom').value = tl.pps; };
document.addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  if (e.code === 'Space'){ e.preventDefault(); preview.toggle(); }
  else if (e.key === 'ArrowLeft') preview.seek(preview.t - 1 / 30);
  else if (e.key === 'ArrowRight') preview.seek(preview.t + 1 / 30);
});

/* formato, nombre, nuevo, exportar */
function updateMeta(){ $('meta').textContent = `${VL.FORMATS[S.format].name.split('(')[0]}· 30 fps${S.duration ? ' · ' + VL.fmt(S.duration) : ''}`; }
VL.fillFormatSelect($('format'), 'vertical');
$('format').onchange = () => { S.format = $('format').value; updateMeta(); rebuild();
  if (S.scenes.some(s => s.media)) toast('Las imágenes ya subidas se ajustaron al formato anterior; vuelve a subirlas si se ven recortadas.'); };
$('pname').oninput = () => { S.name = $('pname').value; save(); };
$('newBtn').onclick = () => { if (!confirm('¿Empezar un video nuevo? El actual se cerrará.')) return; localStorage.removeItem(STORE); location.reload(); };
$('emptyGo').onclick = () => { SX.showTool('script'); $('script').focus(); };
$('exportBtn').onclick = async () => {
  if (!S.scenes.length || !S.duration) return toast('Crea las escenas y genera la vista previa primero.', 'err');
  if (S.stale && !confirm('La voz no coincide con el texto actual. ¿Exportar de todos modos?')) return;
  if (!(await build())) return;
  SX.exportVideo(S.project, $('quality').value, $('pname').value);
};

/* inicio */
SX.tools(tool => { if (tool === 'script' && !S.scenes.length) $('script').focus(); });
restore();
$('format').value = S.format; $('pname').value = S.name;
ui(); updateMeta(); loadVoices(); renderRefs(); renderScenes();
(async () => { await loadPeaks(); drawTimeline(); if (S.scenes.length && S.duration){ await build(); setTimeout(() => { tl.fit(); $('zoom').value = Math.round(tl.pps); }, 80); } })();
})();
