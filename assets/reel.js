/* StudioX · Reel musical: tu video + subtítulos automáticos (Whisper) + cortes, zooms y efectos + guía de estilo + HyperFrames */
(() => {
const { $, esc, toast, clamp } = VL;
const STORE = 'sx_reel_v2';
const LOOKS = [['none', 'Original', ''], ['vivo', 'Vivo', 'saturate(1.35) contrast(1.06)'], ['calido', 'Cálido', 'sepia(.22) saturate(1.15)'],
  ['frio', 'Frío', 'hue-rotate(-12deg) saturate(1.05)'], ['cine', 'Cine', 'contrast(1.12) saturate(.88) brightness(.97)'],
  ['bn', 'Blanco y negro', 'grayscale(1) contrast(1.12)'], ['vintage', 'Vintage', 'sepia(.45) contrast(.95) saturate(.9)']];
const TRANSITIONS = SX.TRANS.map(([v, l]) => [v, l]);
const FX_COLORS = { cam:'#7b3fb8', ritmo:'#b0463f', luz:'#b5791c', retro:'#2f6f9e', fade:'#4b5263' };

let S = { project:null, name:'Mi reel musical', format:'vertical', source:null, duration:0, film:null, peaks:[], beats:[], words:[], lines:[],
  segments:[], effects:[], look:'none', music:null, guide:null };
let history = [], sel = null;   // sel = {track, i}
const preview = new SX.Preview($('screen'));
const tl = new SX.Timeline($('tl'), {
  onSeek: t => preview.seek(t),
  onSelect: (ti, ii) => selectItem(ti, ii),
  onMove: moveItem, onDrop: dropItem,
  onTrim: trim, onTrimEnd: () => { renderSegs(); inspect(); rebuild(); } });

/* ---------------- controles ---------------- */
VL.$('transition').innerHTML = TRANSITIONS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
const cap = new SX.Captions($('capPanel'), { defaults:{ capStyle:'impacto', capAnim:'zoom', capHi:'color', chunk:2, font:'Archivo Black', highlight:'#ff2d3d' },
  onChange: () => rebuild() });
const IDS = ['transition','progress','hook','handle','hookBg','musicVol','autoCut','subMode','model','lang','autoSubs'];
function ui(){
  const o = {}; for (const id of IDS){ const el = $(id); o[id] = el.type === 'checkbox' ? el.checked : el.value; }
  $('musicVolV').textContent = o.musicVol + '%'; $('autoCutV').textContent = (o.autoCut / 10).toFixed(1) + ' s';
  return o;
}
function save(){ localStorage.setItem(STORE, JSON.stringify({ ...S, ui:ui(), cap:cap.get() })); }
function restore(){
  try { const d = JSON.parse(localStorage.getItem(STORE) || 'null'); if (!d) return;
    const u = d.ui || {}, c = d.cap; delete d.ui; delete d.cap; Object.assign(S, d);
    for (const [id, v] of Object.entries(u)){ const el = $(id); if (!el) continue; if (el.type === 'checkbox') el.checked = v; else el.value = v; }
    if (c) cap.set(c);
    const ZM = { golpe:'zoom_golpe', suave:'zoom_suave', sacudida:'sacudida', giro:'giro' };   // proyectos viejos
    if (d.zooms && !d.effects) S.effects = d.zooms.map(z => ({ type:ZM[z.kind] || 'zoom_golpe', t:z.t, d:z.d, intensity:60, x:z.x, y:z.y }));
    delete S.zooms; S.effects = S.effects || [];
  } catch {}
}

/* ---------------- tiempos: video original ↔ reel ---------------- */
function segOut(){ let o = 0; return S.segments.map(s => { const r = { ...s, os:o }; o += s.out - s.in; return r; }); }
const total = () => S.segments.reduce((a, s) => a + (s.out - s.in), 0);
function toOut(t){ for (const s of segOut()) if (t >= s.in - .02 && t <= s.out + .02) return s.os + clamp(t, s.in, s.out) - s.in; return null; }

/* ---------------- línea de tiempo ---------------- */
function drawTimeline(){
  const segs = segOut(), D = total();
  const film = S.film ? { url:S.film.url, count:S.film.count, interval:S.film.interval } : null;
  const tname = v => (TRANSITIONS.find(x => x[0] === v) || ['', ''])[1];
  const video = segs.map((s, i) => ({ start:s.os, end:s.os + s.out - s.in, label: i ? `Clip ${i + 1} · ${tname(s.trans || $('transition').value)}` : 'Clip 1',
    film, srcStart:s.in, trimmable:true, color:'#26324a' }));
  const text = [];
  S.lines.forEach(l => { const a = toOut(l.t), b = toOut(l.end); if (a == null) return; text.push({ start:a, end:Math.max(a + .3, b ?? a + 1), label:l.text, color:'#2f6fd6' }); });
  const audio = segs.map(s => ({ start:s.os, end:s.os + s.out - s.in, label:'Audio de tu video', peaks:{ data:S.peaks, rate:40 }, srcStart:s.in, trimmable:true,
    color:'#16695f', wave:'rgba(160,255,230,.85)' }));
  const lanes = [];   // carriles de efectos: los que se encimen van en otro carril
  S.effects.map((e, i) => ({ e, i })).sort((a, b) => a.e.t - b.e.t).forEach(({ e, i }) => {
    const f = SX.fxById(e.type) || { name:e.type, cat:'cam' };
    let L = lanes.find(l => l.end <= e.t + .001); if (!L){ L = { end:0, items:[] }; lanes.push(L); }
    L.items.push({ start:e.t, end:Math.min(D, e.t + e.d), label:f.name, color:FX_COLORS[f.cat] || '#7b3fb8', trimmable:true, movable:true, ref:i }); L.end = e.t + e.d;
  });
  if (!lanes.length) lanes.push({ items:[] });
  const tracks = [{ id:'video', kind:'video', items:video }, ...lanes.map((l, n) => ({ id:'fx' + n, kind:'fx', items:l.items })),
    { id:'text', kind:'text', items:text }, { id:'audio', kind:'audio', items:audio }];
  if (S.music) tracks.push({ id:'music', kind:'fx', items:[{ start:0, end:D, label:S.music.name || 'Música', color:'#2e7d32' }] });
  tl.set(tracks, D);
  $('tdur').textContent = '/ ' + VL.tc(D);
  $('panelInfo').textContent = S.source ? `${segs.length} clip${segs.length > 1 ? 's' : ''} · ${S.effects.length} efecto${S.effects.length === 1 ? '' : 's'} · ${VL.fmt(D)}` : '';
}
function trim(ti, ii, edge, t){
  const id = tl.tracks[ti].id;
  if (id.startsWith('fx')){
    const z = S.effects[tl.tracks[ti].items[ii].ref]; if (!z) return;
    if (edge === 'end') z.d = +clamp(t - z.t, .2, Math.max(.2, total() - z.t)).toFixed(3);
    else { const end = z.t + z.d; z.t = +clamp(t, 0, end - .2).toFixed(3); z.d = +(end - z.t).toFixed(3); }
    drawTimeline(); return;
  }
  if (id !== 'video' && id !== 'audio') return;
  const segs = segOut(), s = S.segments[ii], so = segs[ii];
  if (edge === 'end') s.out = clamp(s.in + (t - so.os), s.in + .2, S.duration);
  else s.in = clamp(s.in + (t - so.os), 0, s.out - .2);
  drawTimeline();
}
const snapshot = () => JSON.stringify({ segments:S.segments, effects:S.effects });
function pushHistory(){ history.push(snapshot()); if (history.length > 60) history.shift(); }
function undo(){ if (!history.length) return toast('Nada que deshacer.'); Object.assign(S, JSON.parse(history.pop())); afterEdit(); }
function split(){
  const T = preview.t, segs = segOut();
  const i = segs.findIndex(s => T > s.os + .05 && T < s.os + (s.out - s.in) - .05);
  if (i < 0) return toast('Pon el cabezal dentro de un clip para dividirlo.');
  pushHistory();
  const s = S.segments[i], cut = s.in + (T - segs[i].os);
  S.segments.splice(i, 1, { in:s.in, out:cut, trans:s.trans }, { in:cut, out:s.out });
  afterEdit(); toast('Clip dividido', 'ok');
}
function del(){
  if (!sel) return toast('Selecciona un clip o un efecto en la línea de tiempo.');
  if (sel.fx != null){ pushHistory(); S.effects.splice(sel.fx, 1); sel = null; tl.sel = null; afterEdit(); SX.showTool('fx'); return toast('Efecto eliminado'); }
  if (sel.track !== 'video' && sel.track !== 'audio') return toast('Eso no se puede eliminar aquí.');
  if (S.segments.length === 1) return toast('Debe quedar al menos un clip.', 'err');
  pushHistory(); S.segments.splice(sel.i, 1); sel = null; tl.sel = null; afterEdit(); toast('Parte eliminada');
}
function afterEdit(){ renderSegs(); drawTimeline(); inspect(); rebuild(); }
$('aSplit').onclick = $('cSplit').onclick = split;
$('aDel').onclick = $('cDel').onclick = del;
$('aUndo').onclick = undo;
$('cReset').onclick = () => { if (!S.source) return;
  pushHistory(); const a = S.segments[0].in, b = S.segments[S.segments.length - 1].out; S.segments = [{ in:a, out:b }]; afterEdit(); };
$('zoom').oninput = e => tl.zoom(+e.target.value);
$('aFit').onclick = () => { tl.fit(); $('zoom').value = tl.pps; };

/* cortes automáticos al ritmo (no quita nada: solo pone cortes con transición) */
function autoCut(every){
  if (!S.source) return toast('Sube primero tu video.', 'err');
  pushHistory();
  const out = [];
  for (const s of S.segments){
    let a = s.in;
    while (s.out - a > every * 1.4){
      const target = a + every, near = S.beats.filter(b => Math.abs(b - target) <= every * .45 && b > a + .3 && b < s.out - .3);
      const cut = near.length ? near.reduce((p, b) => Math.abs(b - target) < Math.abs(p - target) ? b : p) : target;
      out.push({ in:a, out:cut, trans: out.length ? undefined : s.trans }); a = cut;
    }
    out.push({ in:a, out:s.out });
  }
  S.segments = out; afterEdit();
  toast(`${out.length - 1} cortes puestos al ritmo${S.beats.length ? '' : ' (no detecté golpes: cortes parejos)'}.`, 'ok');
}
$('autoCutBtn').onclick = () => autoCut(+$('autoCut').value / 10);

function renderSegs(){
  const segs = segOut();
  const tOpts = v => `<option value="">Como todos</option>` + TRANSITIONS.map(([k, l]) => `<option value="${k}"${k === v ? ' selected' : ''}>${l}</option>`).join('');
  $('segList').innerHTML = segs.map((s, i) => `<div class="scard" data-i="${i}"><div class="h"><b>Clip ${i + 1}</b>
    <span>${VL.fmt(s.in)}–${VL.fmt(s.out)} · ${(s.out - s.in).toFixed(1)} s</span><span style="flex:1"></span>
    <button class="btn sm icon go" title="Ver"><i data-lucide="play"></i></button></div>
    ${i ? `<select class="tr">${tOpts(s.trans || '')}</select>` : '<div class="muted" style="font-size:11px">Inicio del reel</div>'}</div>`).join('');
  $('segList').querySelectorAll('.scard').forEach(c => {
    const i = +c.dataset.i;
    c.querySelector('.go').onclick = () => { preview.seek(Math.max(0, segs[i].os - (i ? .6 : 0))); preview.play(); };
    const tr = c.querySelector('.tr'); if (tr) tr.onchange = () => { S.segments[i].trans = tr.value || undefined; drawTimeline(); rebuild(); };
  });
  save();
}

/* ---------------- efectos (arrastrar y soltar, mover, ajustar) ---------------- */
function addEffect(type, t){
  if (!S.source) return toast('Sube primero tu video.', 'err');
  const f = SX.fxById(type); if (!f) return;
  const D = total(), d = Math.min(f.d, Math.max(.3, D));
  t = clamp(t ?? preview.t, 0, Math.max(0, D - d));
  pushHistory();
  S.effects.push({ type, t:+t.toFixed(3), d, intensity:60, ...(f.color ? { color: type === 'brillo_intenso' ? '#ff4fd8' : type === 'duotono' ? '#7c5cff' : type === 'glitch' ? '#00e5ff' : '#ffffff' } : {}), ...(f.focus ? { x:50, y:40 } : {}) });
  const i = S.effects.length - 1;
  afterEdit(); focusEffect(i);
  toast(`${f.name} en ${VL.fmt(t)}`, 'ok');
}
function setTransitionAt(tr, t){
  const segs = segOut();
  if (segs.length < 2) return toast('Primero haz un corte (S) o usa “Cortar al ritmo”. Las transiciones van entre clips.', 'err');
  let best = 1; segs.forEach((s, i) => { if (i && Math.abs(s.os - t) < Math.abs(segs[best].os - t)) best = i; });
  pushHistory(); S.segments[best].trans = tr; afterEdit();
  const name = (TRANSITIONS.find(x => x[0] === tr) || ['', tr])[1];
  toast(`Transición “${name}” en el corte ${best} (${VL.fmt(segs[best].os)})`, 'ok');
  selectClip(best);
}
function dropItem(t, data){
  if (!data) return;
  if (data.startsWith('fx:')) addEffect(data.slice(3), t);
  else if (data.startsWith('tr:')) setTransitionAt(data.slice(3), t);
}
function moveItem(ti, ii, start){
  const tr = tl.tracks[ti]; if (!tr || !tr.id.startsWith('fx')) return;
  const e = S.effects[tr.items[ii].ref]; if (!e) return;
  const D = total(); let t = clamp(start, 0, Math.max(0, D - e.d));
  if (Math.abs(t - preview.t) < 8 / tl.pps) t = preview.t;   // se pega al cabezal
  e.t = +t.toFixed(3); tr.items[ii].start = e.t; tr.items[ii].end = e.t + e.d;
}
function selectItem(ti, ii){
  if (ti == null){ sel = null; return; }
  const tr = tl.tracks[ti];
  if (tr.id.startsWith('fx')){ sel = { fx: tr.items[ii].ref }; inspect(true); }
  else if (tr.id === 'video' || tr.id === 'audio'){ sel = { track:tr.id, i:ii }; inspect(true); }
  else if (tr.id === 'text'){ sel = { track:'text', i:ii }; }
  else sel = null;
}
function focusEffect(i){
  sel = { fx:i };
  tl.tracks.forEach((tr, ti) => tr.items.forEach((it, ii) => { if (tr.id.startsWith('fx') && it.ref === i) tl.sel = { ti, ii }; }));
  tl.draw(); inspect(true);
}
function selectClip(i){ sel = { track:'video', i }; tl.sel = { ti:0, ii:i }; tl.draw(); inspect(true); }
const fxLib = new SX.FxLibrary($('fxLib'), { onAdd: id => id.startsWith('fx:') ? addEffect(id.slice(3)) : setTransitionAt(id.slice(3), preview.t) });
$('aZoom').onclick = () => addEffect('zoom_golpe');
$('aFx').onclick = () => SX.showTool('fx');

/* panel de ajustes del elemento seleccionado */
function inspect(show){
  const box = $('inspector');
  if (!sel || (sel.fx == null && sel.track !== 'video' && sel.track !== 'audio')){ if (show) SX.showTool('fx'); return; }
  const D = total();
  if (sel.fx != null){
    const e = S.effects[sel.fx]; if (!e){ sel = null; return; }
    const f = SX.fxById(e.type);
    const foci = [['50,35','Cara (arriba)'], ['50,50','Centro'], ['50,70','Abajo'], ['30,45','Izquierda'], ['70,45','Derecha']];
    box.innerHTML = `<button class="backlink" id="iBack"><i data-lucide="arrow-left"></i> Biblioteca de efectos</button>
      <div class="insp-head"><div class="fxthumb pv-${f.pv}"><div class="img"></div><div class="ov"></div><div class="ov2"></div></div>
        <div><h3>${f.name}</h3><p>${f.desc}</p></div></div>
      <div class="grid2"><div><label>Empieza en (s)</label><input type="number" id="iT" step="0.05" min="0" value="${e.t.toFixed(2)}"></div>
        <div><label>Duración (s)</label><input type="number" id="iD" step="0.05" min="0.2" value="${e.d.toFixed(2)}"></div></div>
      <label>Intensidad: <b id="iIV">${e.intensity}%</b></label><input type="range" id="iI" min="5" max="100" value="${e.intensity}">
      ${f.color ? `<label>Color</label><input type="color" id="iC" value="${e.color || '#ffffff'}">` : ''}
      ${f.focus ? `<label>Punto de enfoque</label><select id="iF">${foci.map(([v, l]) => `<option value="${v}"${v === `${e.x},${e.y}` ? ' selected' : ''}>${l}</option>`).join('')}</select>` : ''}
      <div class="insp-actions">
        <button class="btn" id="iPlay"><i data-lucide="play"></i> Ver efecto</button>
        <button class="btn" id="iDup"><i data-lucide="copy"></i> Duplicar</button>
        <button class="btn" id="iHere"><i data-lucide="crosshair"></i> Mover al cabezal</button>
        <button class="btn" id="iAll"><i data-lucide="maximize-2"></i> Todo el video</button>
      </div>
      <button class="btn" style="width:100%;margin-top:6px;color:var(--err)" id="iDel"><i data-lucide="trash-2"></i> Eliminar efecto</button>
      <p class="hint">También puedes arrastrar el efecto en la línea de tiempo para moverlo y estirar sus bordes amarillos.</p>`;
    const upd = (fn, now) => { fn(); drawTimeline(); focusSel(); rebuild(); };
    $('iBack').onclick = () => { sel = null; tl.sel = null; tl.draw(); SX.showTool('fx'); };
    $('iT').onchange = () => { pushHistory(); upd(() => { e.t = +clamp(+$('iT').value || 0, 0, Math.max(0, D - .2)).toFixed(3); e.d = Math.min(e.d, D - e.t); }); };
    $('iD').onchange = () => { pushHistory(); upd(() => { e.d = +clamp(+$('iD').value || .2, .2, Math.max(.2, D - e.t)).toFixed(3); }); };
    $('iI').oninput = () => { e.intensity = +$('iI').value; $('iIV').textContent = e.intensity + '%'; rebuild(); save(); };
    if ($('iC')) $('iC').oninput = () => { e.color = $('iC').value; rebuild(); save(); };
    if ($('iF')) $('iF').onchange = () => { const [x, y] = $('iF').value.split(',').map(Number); e.x = x; e.y = y; rebuild(); save(); };
    $('iPlay').onclick = () => { preview.seek(Math.max(0, e.t - .6)); preview.play(); };
    $('iDup').onclick = () => { pushHistory(); S.effects.push({ ...e, t:+Math.min(D - e.d, e.t + e.d).toFixed(3) }); afterEdit(); focusEffect(S.effects.length - 1); };
    $('iHere').onclick = () => { pushHistory(); upd(() => { e.t = +clamp(preview.t, 0, Math.max(0, D - e.d)).toFixed(3); }); };
    $('iAll').onclick = () => { pushHistory(); upd(() => { e.t = 0; e.d = +D.toFixed(3); }); };
    $('iDel').onclick = del;
  } else {
    const segs = segOut(), i = sel.i, sg = segs[i]; if (!sg){ sel = null; return; }
    const tOpts = v => `<option value="">Como todos los cortes</option>` + TRANSITIONS.map(([k, l]) => `<option value="${k}"${k === v ? ' selected' : ''}>${l}</option>`).join('');
    box.innerHTML = `<button class="backlink" id="iBack"><i data-lucide="arrow-left"></i> Biblioteca de efectos</button>
      <div class="insp-head"><div><h3>Clip ${i + 1}</h3><p>Del video original ${VL.fmt(sg.in)} a ${VL.fmt(sg.out)} · dura ${(sg.out - sg.in).toFixed(1)} s</p></div></div>
      ${i ? `<label>Transición al entrar a este clip</label><select id="iTr">${tOpts(sg.trans || '')}</select>
             <p class="hint">También puedes arrastrar una transición desde la biblioteca y soltarla sobre el corte.</p>` : '<p class="hint">Es el primer clip: no lleva transición de entrada. Para que aparezca suave usa el efecto “Aparecer desde negro”.</p>'}
      <div class="insp-actions">
        <button class="btn" id="iPlay"><i data-lucide="play"></i> Ver clip</button>
        <button class="btn" id="iSplit"><i data-lucide="scissors"></i> Dividir aquí</button>
      </div>
      <button class="btn" style="width:100%;margin-top:6px;color:var(--err)" id="iDel"><i data-lucide="trash-2"></i> Eliminar esta parte</button>
      <p class="hint">Estira los bordes amarillos del clip en la línea de tiempo para recortarlo.</p>`;
    $('iBack').onclick = () => { sel = null; tl.sel = null; tl.draw(); SX.showTool('fx'); };
    if ($('iTr')) $('iTr').onchange = () => { pushHistory(); S.segments[i].trans = $('iTr').value || undefined; renderSegs(); drawTimeline(); rebuild(); };
    $('iPlay').onclick = () => { preview.seek(Math.max(0, sg.os - (i ? .6 : 0))); preview.play(); };
    $('iSplit').onclick = split;
    $('iDel').onclick = del;
  }
  if (show){ document.querySelectorAll('.tool').forEach(x => x.classList.remove('on'));
    document.querySelectorAll('.nle-panel .pane').forEach(p => p.classList.toggle('on', p.id === 'pane-inspect'));
    $('panelTitle').textContent = 'Ajustes'; }
}
function focusSel(){ if (sel && sel.fx != null) focusEffect(sel.fx); }

/* ---------------- subtítulos ---------------- */
function renderLines(){
  $('lineCount').textContent = S.lines.length ? `(${S.lines.length} líneas)` : '';
  if (!S.lines.length){ $('lineList').innerHTML = '<div class="empty">Pulsa “Generar subtítulos automáticos” o pega tu letra abajo.</div>'; return; }
  $('lineList').innerHTML = S.lines.map((l, i) => `<div class="lrow" data-i="${i}"><input type="text" class="t" value="${VL.fmtPrecise(l.t)}" title="Tiempo en el video original">
    <input type="text" class="x" value="${esc(l.text)}"><button class="rm" title="Borrar línea"><i data-lucide="x"></i></button></div>`).join('');
  $('lineList').querySelectorAll('.lrow').forEach(row => {
    const l = S.lines[row.dataset.i];
    row.querySelector('.x').onchange = e => { l.text = e.target.value; l.words = rewordLine(l); rebuild(); drawTimeline(); };
    row.querySelector('.t').onchange = e => { const t = VL.parseTime(e.target.value); if (t != null){ const d = t - l.t; l.t = t; l.end += d; l.words.forEach(w => w.t += d); rebuild(); drawTimeline(); } };
    row.querySelector('.t').onfocus = () => { const o = toOut(l.t); if (o != null) preview.seek(o); };
    row.querySelector('.rm').onclick = () => { S.lines.splice(row.dataset.i, 1); renderLines(); rebuild(); drawTimeline(); };
  });
}
function rewordLine(l){
  const toks = l.text.split(/\s+/).filter(Boolean), span = Math.max(.4, l.end - l.t);
  if (l.words && l.words.length === toks.length) return l.words.map((w, i) => ({ ...w, w:toks[i] }));
  return toks.map((w, i) => ({ w, t:l.t + span * i / toks.length, d:span / toks.length }));
}
const shiftLines = d => { S.lines.forEach(l => { l.t += d; l.end += d; l.words.forEach(w => w.t += d); }); renderLines(); rebuild(); drawTimeline(); };
$('shiftM').onclick = () => shiftLines(-.1);
$('shiftP').onclick = () => shiftLines(.1);
$('autoSubsBtn').onclick = async () => {
  if (!S.source) return toast('Sube primero tu video.', 'err');
  if (S.lines.length && !confirm('Esto reemplaza los subtítulos actuales. ¿Continuar?')) return;
  const o = ui(), box = SX.jobBox($('subJobs'), 'Whisper está escuchando tu video');
  $('autoSubsBtn').disabled = true;
  try {
    const { job } = await VL.api('/api/reel/subtitles', { project:S.project, model:o.model, language:o.lang, mode:o.subMode });
    const r = await VL.waitJob(job, (p, m) => box.set(p, m)); box.done();
    S.words = r.words; S.lines = r.lines.map(l => ({ text:l.text, t:l.t, end:l.end, words:l.words }));
    renderLines(); drawTimeline(); rebuild();
    toast(r.lines.length ? `Subtítulos listos: ${r.lines.length} líneas.` : 'No se detectó voz en el video.', r.lines.length ? 'ok' : 'err');
  } catch (e){ box.fail(e.message); toast(e.message, 'err'); }
  $('autoSubsBtn').disabled = false;
};
$('alignBtn').onclick = async () => {
  const lines = $('myLyrics').value.split('\n').map(s => s.trim()).filter(Boolean);
  if (!lines.length) return toast('Pega tu letra primero.', 'err');
  if (!S.words.length) return toast('Primero genera los subtítulos automáticos para que Whisper escuche tu voz.', 'err');
  try {
    const r = await VL.api('/api/whisper/align-words', { lines, words:S.words });
    S.lines = r.lines.map(l => { const toks = l.text.split(/\s+/);
      const ws = l.words.length === toks.length ? l.words.map((w, i) => ({ ...w, w:toks[i] })) : null;
      const ln = { text:l.text, t:l.t, end:l.end, words:[] }; ln.words = ws || rewordLine(ln); return ln; });
    renderLines(); drawTimeline(); rebuild();
    toast(`Letra alineada: ${r.found} de ${r.total} líneas encontradas en tu voz.`, 'ok');
  } catch (e){ toast(e.message, 'err'); }
};

/* ---------------- color ---------------- */
function renderLooks(){
  const film = S.film;
  $('looks').innerHTML = LOOKS.map(([id, name, css]) => {
    const bgi = film ? `background-image:url('${film.url}');background-size:${film.count * 100}% 100%;background-position:${Math.min(film.count - 1, Math.floor(film.count / 3)) / Math.max(1, film.count - 1) * 100}% 0;` : '';
    return `<button class="look ${S.look === id ? 'on' : ''}" data-id="${id}"><div class="ph" style="${bgi}filter:${css || 'none'}"></div><span>${name}</span></button>`;
  }).join('');
  $('looks').querySelectorAll('.look').forEach(b => b.onclick = () => { S.look = b.dataset.id; renderLooks(); rebuild(); });
}

/* ---------------- GUÍA: reels de referencia → consejos + aplicar estilo ---------------- */
SX.dropzone($('guideDrop'), { accept:'video/*', multiple:true, onFiles: async files => {
  files = files.filter(f => f.type.startsWith('video')).slice(0, 6);
  if (!files.length) return toast('Elige archivos de video.', 'err');
  const box = SX.jobBox($('guideJobs'), `Analizando ${files.length} reel${files.length > 1 ? 's' : ''} de guía`);
  try {
    if (!S.project) S.project = (await VL.api('/api/project/new', { kind:'reel' })).project;
    const ups = [];
    for (let i = 0; i < files.length; i++){
      const up = await VL.upload(files[i], p => box.set((i + p) / files.length * .25, `Subiendo ${i + 1}/${files.length}… ${Math.round(p * 100)}%`));
      ups.push(up.id);
    }
    const { job } = await VL.api('/api/reference/analyze', { project:S.project, uploads:ups, whisper:true });
    const res = await VL.waitJob(job, (p, m) => box.set(.25 + p * .75, m)); box.done();
    S.guide = { profiles:res.profiles.map((p, i) => ({ ...p, name:files[i].name })), style:res.style };
    renderGuide(); save();
    toast('Guía analizada. Mira los consejos y pulsa “Aplicar estilo”.', 'ok');
  } catch (e){ box.fail(e.message); toast(e.message, 'err'); }
} });
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
function hexRGB(h){ const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function advise(g){
  const st = g.style, P = g.profiles, n = P.length;
  const shot = st.shot, cpm = P.reduce((a, p) => a + p.cuts_per_min, 0) / n, refDur = P.reduce((a, p) => a + p.duration, 0) / n;
  const bright = P.reduce((a, p) => a + p.brightness, 0) / n, sat = st.saturation;
  const warmth = st.palette.reduce((a, h) => { const [r, , b] = hexRGB(h); return a + (r - b) / 255; }, 0) / Math.max(1, st.palette.length);
  const myDur = total(), pace = st.pace, wpm = st.wpm;
  const s = {   // ajustes que se aplican con un clic
    transition: shot < 1.2 ? 'aleatorio' : shot < 2.2 ? 'zoom' : shot < 3.5 ? 'barrido' : 'suave',
    motion: shot < 1.5 ? 'zoom_ritmo' : shot < 3 ? 'sacudida_ritmo' : shot < 5 ? 'ken_burns' : 'respirar',
    motionAmt: pace === 'rapido' ? 16 : pace === 'medio' ? 12 : 8,
    cutEvery: clamp(shot, .6, 6), beatFlash: shot < 1.5,
    look: sat < .08 ? 'bn' : warmth > .08 ? 'calido' : warmth < -.06 ? 'frio' : sat > .45 ? 'vivo' : bright < .35 ? 'cine' : 'none',
    vignette: bright < .42, warm: warmth > .08, bars: pace === 'lento' && bright < .45,
    tpl: !wpm ? 'Cine elegante' : wpm > 170 ? 'Viral amarillo' : wpm > 120 ? 'Caja TikTok' : 'Karaoke',
    highlight: st.colors.highlight, box: st.colors.accent,
  };
  const L = { calido:'Cálido', frio:'Frío', vivo:'Vivo', cine:'Cine', bn:'Blanco y negro', none:'Original' };
  const T = Object.fromEntries(TRANSITIONS), M = { zoom_ritmo:'Zoom al ritmo', sacudida_ritmo:'Sacudida al ritmo', ken_burns:'Ken Burns', respirar:'Respirar' };
  const tips = [
    ['scissors', `<b>Ritmo de cortes:</b> tus guías cambian de plano cada <b>${shot.toFixed(1)} s</b> (${plural(Math.round(cpm), 'corte', 'cortes')} por minuto). ` +
      (myDur ? `Para tu reel de ${myDur.toFixed(0)} s serían unos <b>${plural(Math.max(1, Math.round(myDur / shot) - 1), 'corte', 'cortes')}</b>. Usa “Cortar al ritmo de la música” cada ${s.cutEvery.toFixed(1)} s.` : 'Sube tu video para calcular cuántos cortes necesitas.')],
    ['sparkles', `<b>Transiciones:</b> con ese ritmo funciona <b>${T[s.transition]}</b>. ${shot < 2 ? 'Los cortes rápidos se sienten más con zoom o flash en el golpe de la música.' : 'Con planos largos, transiciones suaves se ven más profesionales.'}`],
    ['zoom-in', `<b>Cámara y zooms:</b> usa <b>${M[s.motion]}</b>. ${pace !== 'lento' ? 'Añade zooms de golpe (tecla Z) en las palabras más fuertes del coro.' : 'Usa zooms suaves en los momentos emotivos.'}`],
    ['palette', `<b>Color:</b> brillo ${Math.round(bright * 100)}%, saturación ${Math.round(sat * 100)}%, tono ${warmth > .08 ? 'cálido' : warmth < -.06 ? 'frío' : 'neutro'}. Look recomendado: <b>${L[s.look]}</b>${s.vignette ? ' con viñeta' : ''}${s.warm ? ' y luz cálida' : ''}.
      <div class="swatches">${st.palette.map(c => `<span style="background:${c}"></span>`).join('')}</div>`],
    ['captions', wpm ? `<b>Subtítulos:</b> en tus guías se habla/canta a <b>${wpm} palabras por minuto</b>. Te sirve la plantilla <b>${s.tpl}</b>${wpm > 150 ? ', con pocas palabras a la vez para que se lean rápido' : ''}.`
      : `<b>Subtítulos:</b> tus guías casi no tienen voz. Usa subtítulos discretos (plantilla <b>${s.tpl}</b>) o solo un título gancho.`],
    ['timer', `<b>Duración:</b> tus guías duran ~<b>${refDur.toFixed(0)} s</b>. ` + (myDur > refDur * 1.3 ? `Tu reel dura ${myDur.toFixed(0)} s: recorta y deja solo la mejor parte (por ejemplo el coro).` : myDur ? 'Tu reel tiene una duración parecida. Bien.' : '')],
    ['flame', `<b>Gancho:</b> los primeros 1–2 s deciden si la gente se queda. Empieza en la parte más fuerte de la canción y pon un <b>título</b> arriba (pestaña Subtítulos → Textos fijos).`],
  ];
  if (st.format === 'vertical' && S.format !== 'vertical') tips.push(['smartphone', '<b>Formato:</b> tus guías son verticales (9:16). Cambia el formato arriba a TikTok · Reels.']);
  return { s, tips };
}
function renderGuide(){
  const g = S.guide;
  if (!g){ $('guideCards').innerHTML = ''; $('guideAdvice').innerHTML = ''; return; }
  $('guideCards').innerHTML = g.profiles.map(r => `<div class="refcard"><img src="${r.thumbs[0] || ''}" alt="">
    <div><b>${esc(r.name || 'Reel de guía')}</b><div>${r.duration}s · ${r.cuts} cortes (${r.cuts_per_min}/min) · plano ${r.shot}s</div>
    <div>${r.wpm ? `voz ${r.wpm} pal/min` : 'sin voz clara'} · brillo ${Math.round(r.brightness * 100)}%</div>
    <div class="thumbs">${r.thumbs.slice(1).map(t => `<img src="${t}" alt="">`).join('')}</div></div></div>`).join('');
  const { tips } = advise(g);
  $('guideAdvice').innerHTML = `<div class="section-t">Cómo lograr algo parecido</div>
    <ul class="advice">${tips.map(([ic, h]) => `<li><i data-lucide="${ic}"></i><div>${h}</div></li>`).join('')}</ul>
    <button class="btn pri" style="width:100%" id="applyGuide"><i data-lucide="wand-sparkles"></i> Aplicar estilo de la guía a mi reel</button>
    <p class="hint">Aplica transición, movimiento de cámara, cortes al ritmo, look de color, efectos y estilo de subtítulos. Puedes deshacer los cortes con Ctrl+Z.</p>`;
  $('applyGuide').onclick = applyGuide;
}
function applyGuide(){
  const { s } = advise(S.guide);
  $('transition').value = s.transition;
  const D = total(), full = (type, intensity) => ({ type, t:0, d:+D.toFixed(3), intensity, x:50, y:40 });
  if (S.source){
    pushHistory();
    S.effects = S.effects.filter(e => !e.guide);
    const add = [full(s.motion, s.motionAmt * 3)];
    if (s.beatFlash) add.push(full('flash_ritmo', 55));
    if (s.vignette) add.push(full('vineta', 55));
    if (s.warm) add.push(full('luz_calida', 45));
    if (s.bars) add.push(full('cine', 60));
    add.push({ type:'fundido_entrada', t:0, d:.6, intensity:100 });
    S.effects.push(...add.map(e => ({ ...e, guide:true })));
  }
  S.look = s.look; renderLooks();
  const tpl = SX.CAP_TEMPLATES.find(t => t.name === s.tpl);
  if (tpl) cap.set({ ...tpl.v, highlight:s.highlight, box:s.box });
  $('autoCut').value = Math.round(s.cutEvery * 10); ui();
  if (S.source) autoCut(s.cutEvery); else { drawTimeline(); rebuild(); }
  toast('Estilo de la guía aplicado. Revisa la vista previa.', 'ok');
}

/* ---------------- subir video ---------------- */
async function importVideo(file){
  if (!file.type.startsWith('video')) return toast('Elige un archivo de video.', 'err');
  SX.showTool('media');
  const o = ui();
  try {
    if (!S.project) S.project = (await VL.api('/api/project/new', { kind:'reel' })).project;
    const { up, res } = await SX.uploadAndRun(file, $('jobs'), file.name, up =>
      VL.api('/api/reel/import', { project:S.project, upload:up.id, format:S.format, model:o.model, language:o.lang, auto:o.autoSubs, mode:o.subMode }));
    Object.assign(S, { source:res.source, duration:res.duration, film:res.filmstrip, peaks:res.peaks, beats:res.beats || [], words:res.words, upload:up.id,
      lines:res.lines.map(l => ({ text:l.text, t:l.t, end:l.end, words:l.words })), segments:[{ in:0, out:res.duration }], effects:[] });
    if ($('pname').value === 'Mi reel musical'){ $('pname').value = file.name.replace(/\.[^.]+$/, ''); S.name = $('pname').value; }
    history = []; afterLoad();
    if (o.autoSubs) toast(res.lines.length ? `Whisper encontró ${res.lines.length} líneas.` : 'Video listo. No se detectó voz: pega tu letra en Subtítulos.', 'ok');
    else toast('Video listo. Genera los subtítulos cuando quieras.', 'ok');
    SX.showTool(S.guide ? 'guide' : 'subs');
  } catch (e){ toast(e.message, 'err'); }
}
/* abrir un clip que viene de ClipCut (reel.html?upload=…&name=…) */
async function importFromUpload(upId, name){
  SX.showTool('media');
  const o = ui(), box = SX.jobBox($('jobs'), name || 'Clip de ClipCut');
  try {
    S.project = (await VL.api('/api/project/new', { kind:'reel' })).project;
    const { job } = await VL.api('/api/reel/import', { project:S.project, upload:upId, format:S.format, model:o.model, language:o.lang, auto:true, mode:o.subMode });
    const res = await VL.waitJob(job, (p, m) => box.set(p, m)); box.done();
    Object.assign(S, { source:res.source, duration:res.duration, film:res.filmstrip, peaks:res.peaks, beats:res.beats || [], words:res.words, upload:upId,
      lines:res.lines.map(l => ({ text:l.text, t:l.t, end:l.end, words:l.words })), segments:[{ in:0, out:res.duration }], effects:[] });
    $('pname').value = S.name = name || 'Clip de ClipCut';
    history = []; afterLoad(); SX.showTool('subs');
    toast(res.lines.length ? `Clip listo con ${res.lines.length} líneas de subtítulos.` : 'Clip listo.', 'ok');
  } catch (e){ box.fail(e.message); toast(e.message, 'err'); }
}
{ const q = new URLSearchParams(location.search);
  if (/^[a-f0-9]{16}$/.test(q.get('upload') || '')){ window.history.replaceState(null, '', 'reel.html'); setTimeout(() => importFromUpload(q.get('upload'), (q.get('name') || '').slice(0, 80)), 50); } }
SX.dropzone($('drop'), { accept:'video/*', onFiles: f => importVideo(f[0]) });
SX.dropzone($('bigDrop'), { accept:'video/*', onFiles: f => importVideo(f[0]) });

/* música */
SX.dropzone($('musicDrop'), { accept:'audio/*', onFiles: async f => {
  if (!S.project) return toast('Sube primero tu video.', 'err');
  try {
    const { res } = await SX.uploadAndRun(f[0], $('pane-sound'), f[0].name, up => VL.api('/api/project/asset', { project:S.project, upload:up.id, kind:'audio' }));
    S.music = { src:res.src, duration:res.duration, name:f[0].name }; $('musicName').textContent = f[0].name; drawTimeline(); rebuild();
  } catch (e){ toast(e.message, 'err'); }
} });
$('musicClear').onclick = () => { S.music = null; $('musicName').textContent = 'Sin música · se usa solo el audio de tu video'; drawTimeline(); rebuild(); };

/* ---------------- composición y vista previa ---------------- */
function config(){
  const o = ui(), c = cap.get();
  return { project:S.project, format:S.format, source:S.source, look:S.look, segments:S.segments, lines:S.lines, beats:S.beats,
    music: S.music ? { ...S.music, volume:o.musicVol / 100 } : null, hook:o.hook, handle:o.handle,
    effects:S.effects, style:{ ...c, hookBg:o.hookBg, transition:o.transition, progress:o.progress } };
}
const rebuild = SX.debounce(async () => {
  save();
  if (!S.source) return;
  $('buildState').textContent = 'Actualizando vista previa…';
  try { const r = await VL.api('/api/reel/build', { config:config() }); preview.load(r.url); $('buildState').textContent = 'Vista previa al día'; }
  catch (e){ $('buildState').textContent = ''; toast(e.message, 'err'); }
}, 450);
['transition','progress','hook','handle','hookBg','musicVol'].forEach(id =>
  $(id).addEventListener('input', () => { ui(); if (id === 'transition') drawTimeline(); rebuild(); }));
['autoCut','subMode','model','lang','autoSubs'].forEach(id => $(id).addEventListener('input', () => { ui(); save(); }));

/* transporte */
preview.on(m => {
  $('tc').textContent = VL.tc(m.t);
  if ($('bPlay').dataset.p !== String(m.playing)){ $('bPlay').dataset.p = m.playing; VL.setPlayIcon($('bPlay'), m.playing); }
  tl.setTime(m.t, m.playing);
  document.querySelectorAll('#lineList .lrow').forEach(r => { const l = S.lines[r.dataset.i]; const a = l && toOut(l.t);
    r.classList.toggle('cur', a != null && m.t >= a && m.t < (toOut(l.end) ?? a + 1)); });
});
$('bPlay').onclick = () => preview.toggle();
$('bStart').onclick = () => preview.seek(0);
$('bEnd').onclick = () => preview.seek(total());
$('bBack').onclick = () => preview.seek(preview.t - 5);
$('bFwd').onclick = () => preview.seek(preview.t + 5);
document.addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  if (e.code === 'Space'){ e.preventDefault(); preview.toggle(); }
  else if (e.key === 's' || e.key === 'S') split();
  else if (e.key === 'z' && !e.ctrlKey && !e.metaKey) addEffect('zoom_golpe');
  else if (e.key === 'Delete' || e.key === 'Backspace') del();
  else if ((e.ctrlKey || e.metaKey) && e.key === 'z') undo();
  else if (e.key === 'ArrowLeft') preview.seek(preview.t - 1 / 30);
  else if (e.key === 'ArrowRight') preview.seek(preview.t + 1 / 30);
});

/* formato, nombre, nuevo, exportar */
VL.fillFormatSelect($('format'), 'vertical');
const meta = () => { $('meta').textContent = VL.FORMATS[S.format].name.split('(')[0] + '· 30 fps'; };
$('format').onchange = () => {
  if (S.source && !confirm('Cambiar el formato requiere volver a subir el video. ¿Continuar?')){ $('format').value = S.format; return; }
  S.format = $('format').value; meta();
  if (S.source) toast('Vuelve a subir el video para prepararlo en el nuevo formato.'); save();
};
$('pname').oninput = () => { S.name = $('pname').value; save(); };
$('newBtn').onclick = () => { if (!confirm('¿Empezar un reel nuevo? El actual se cerrará.')) return; localStorage.removeItem(STORE); location.reload(); };
$('exportBtn').onclick = async () => {
  if (!S.source) return toast('Sube primero tu video.', 'err');
  try { await VL.api('/api/reel/build', { config:config() }); } catch (e){ return toast(e.message, 'err'); }
  SX.exportVideo(S.project, $('quality').value, $('pname').value);
};

function afterLoad(){
  $('empty').style.display = S.source ? 'none' : '';
  $('videoInfo').textContent = S.source ? `Video cargado: ${VL.fmt(S.duration)} · ${S.words.length} palabras · ${S.beats.length} golpes de música detectados` : '';
  renderSegs(); renderLines(); renderLooks(); renderGuide(); drawTimeline(); rebuild();
  setTimeout(() => { tl.fit(); $('zoom').value = Math.round(tl.pps); }, 60);
}

/* inicio */
SX.tools();
restore();
$('format').value = S.format; $('pname').value = S.name; meta(); ui();
if (S.music) $('musicName').textContent = S.music.name || 'Música';
afterLoad();
})();
