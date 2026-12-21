/* StudioX · editor compartido: vista previa HyperFrames, línea de tiempo multipista, subidas y exportación */
const SX = (() => {
const { $, clamp, esc, toast } = VL;

/* ======================= vista previa (iframe con la composición HyperFrames) ======================= */
class Preview {
  constructor(box){
    this.box = box; this.iframe = null; this.t = 0; this.d = 0; this.playing = false; this.ls = [];
    window.addEventListener('message', e => {
      if (!this.iframe || e.source !== this.iframe.contentWindow) return;
      const m = e.data; if (!m || !m.hf) return;
      this.t = m.t; this.d = m.d; this.playing = m.playing; this.ls.forEach(f => f(m));
    });
  }
  load(url, autoplay){
    const t = this.t, resume = autoplay || this.playing;
    if (!this.iframe){ this.iframe = document.createElement('iframe'); this.iframe.allow = 'autoplay'; this.iframe.title = 'Vista previa'; this.box.appendChild(this.iframe); }
    this.iframe.onload = resume ? () => setTimeout(() => this.play(), 350) : null;
    this.iframe.src = url + (url.includes('?') ? '&' : '?') + 't=' + t.toFixed(3) + '&r=' + Date.now();
  }
  send(m){ if (this.iframe && this.iframe.contentWindow) this.iframe.contentWindow.postMessage({ hf:true, ...m }, '*'); }
  play(){ this.send({ cmd:'play' }); }
  pause(){ this.send({ cmd:'pause' }); }
  toggle(){ this.playing ? this.pause() : this.play(); }
  seek(t){ this.t = clamp(t, 0, this.d || t); this.send({ cmd:'seek', t:this.t }); }
  on(f){ this.ls.push(f); }
}

/* ======================= línea de tiempo multipista ======================= */
const TRACK_H = { video:66, text:34, audio:50, fx:30, scene:44 };
class Timeline {
  constructor(wrap, opts = {}){
    this.wrap = wrap; this.cv = document.createElement('canvas'); wrap.appendChild(this.cv);
    this.ctx = this.cv.getContext('2d'); this.o = opts;
    this.pps = 60; this.dur = 0; this.tracks = []; this.t = 0; this.sel = null; this.imgs = {}; this.drag = null; this.raf = 0;
    new ResizeObserver(() => this.draw()).observe(wrap);
    this.cv.addEventListener('mousedown', e => this.down(e));
    window.addEventListener('mousemove', e => this.move(e));
    window.addEventListener('mouseup', () => {
      if (this.drag && (this.drag.kind === 'trim' || (this.drag.kind === 'move' && this.drag.moved)) && this.o.onTrimEnd) this.o.onTrimEnd();
      this.drag = null; this.cv.style.cursor = ''; });
    this.cv.addEventListener('mousemove', e => { if (!this.drag){ const h = this.hit(e); this.cv.style.cursor = h.edge ? 'ew-resize' : (h.item && h.item.movable) ? 'grab' : ''; } });
    // soltar efectos arrastrados desde la biblioteca
    wrap.addEventListener('dragover', e => { if (!this.o.onDrop) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
      const r = this.cv.getBoundingClientRect(); this.dropT = clamp(this.T(e.clientX - r.left), 0, this.dur); this.request(); });
    wrap.addEventListener('dragleave', () => { this.dropT = null; this.request(); });
    wrap.addEventListener('drop', e => { if (!this.o.onDrop) return; e.preventDefault();
      const r = this.cv.getBoundingClientRect(), t = clamp(this.T(e.clientX - r.left), 0, this.dur); this.dropT = null; this.request();
      this.o.onDrop(t, e.dataTransfer.getData('text/plain'), e.clientY - r.top); });
  }
  X(t){ return 14 + t * this.pps; }
  T(x){ return Math.max(0, (x - 14) / this.pps); }
  set(tracks, dur){ this.tracks = tracks; this.dur = dur || 0; this.draw(); }
  zoom(pps){ const keep = this.t; this.pps = pps; this.draw(); this.follow(keep, true); }
  fit(){ const w = this.wrap.clientWidth - 40; if (this.dur > 0) this.zoom(Math.max(4, Math.min(300, w / this.dur))); }
  setTime(t, follow){ this.t = t; if (follow) this.follow(t); this.request(); }
  follow(t, center){
    const x = this.X(t), sl = this.wrap.scrollLeft, w = this.wrap.clientWidth;
    if (center) this.wrap.scrollLeft = x - w / 2;
    else if (x > sl + w - 60 || x < sl) this.wrap.scrollLeft = x - 80;
  }
  request(){ if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); }); }
  img(url){
    if (!url) return null;
    if (!this.imgs[url]){ const im = new Image(); im.onload = () => this.request(); im.src = url; this.imgs[url] = im; }
    return this.imgs[url].complete && this.imgs[url].naturalWidth ? this.imgs[url] : null;
  }
  layout(){
    let y = 30; const rows = [];
    for (const tr of this.tracks){ const h = TRACK_H[tr.kind] || 40; rows.push({ y, h }); y += h + 6; }
    return { rows, height: Math.max(y + 8, this.wrap.clientHeight - 2) };
  }
  hit(e){
    const r = this.cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (y < 28) return { ruler:true, x };
    const { rows } = this.layout();
    for (let ti = 0; ti < this.tracks.length; ti++){
      const row = rows[ti]; if (y < row.y || y > row.y + row.h) continue;
      const items = this.tracks[ti].items || [];
      for (let ii = 0; ii < items.length; ii++){
        const it = items[ii], x0 = this.X(it.start), x1 = this.X(it.end);
        if (x >= x0 - 4 && x <= x1 + 4){
          let edge = null;
          if (it.trimmable){ if (Math.abs(x - x0) < 7) edge = 'start'; else if (Math.abs(x - x1) < 7) edge = 'end'; }
          return { ti, ii, edge, x, item:it };
        }
      }
      return { ti, x };
    }
    return { x };
  }
  down(e){
    const h = this.hit(e);
    if (h.edge){ this.sel = { ti:h.ti, ii:h.ii }; this.drag = { kind:'trim', ti:h.ti, ii:h.ii, edge:h.edge }; this.o.onSelect && this.o.onSelect(h.ti, h.ii); this.draw(); return; }
    if (h.item){ this.sel = { ti:h.ti, ii:h.ii }; this.o.onSelect && this.o.onSelect(h.ti, h.ii);
      if (h.item.movable){ this.drag = { kind:'move', ti:h.ti, ii:h.ii, off:this.T(h.x) - h.item.start, moved:false }; this.cv.style.cursor = 'grabbing'; this.draw(); return; } }
    else if (!h.ruler){ this.sel = null; this.o.onSelect && this.o.onSelect(null, null); }
    this.drag = { kind:'seek' }; this.o.onSeek && this.o.onSeek(clamp(this.T(h.x), 0, this.dur)); this.draw();
  }
  move(e){
    if (!this.drag) return;
    const r = this.cv.getBoundingClientRect(), t = clamp(this.T(e.clientX - r.left), 0, this.dur + 600);
    if (this.drag.kind === 'seek') this.o.onSeek && this.o.onSeek(Math.min(t, this.dur));
    else if (this.drag.kind === 'move'){ if (this.o.onMove){ this.drag.moved = true; this.o.onMove(this.drag.ti, this.drag.ii, Math.max(0, t - this.drag.off)); this.draw(); } }
    else if (this.o.onTrim){ this.o.onTrim(this.drag.ti, this.drag.ii, this.drag.edge, t); this.draw(); }
  }
  draw(){
    const dpr = window.devicePixelRatio || 1, c = this.ctx;
    const { rows, height } = this.layout();
    const W = Math.max(this.wrap.clientWidth, this.X(this.dur) + 80), H = height;
    if (this.cv.width !== Math.round(W * dpr) || this.cv.height !== Math.round(H * dpr)){
      this.cv.width = Math.round(W * dpr); this.cv.height = Math.round(H * dpr); this.cv.style.width = W + 'px'; this.cv.style.height = H + 'px';
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    c.fillStyle = '#141519'; c.fillRect(0, 0, W, H);
    // regla
    c.fillStyle = '#1c1d22'; c.fillRect(0, 0, W, 26);
    const steps = [.5, 1, 2, 5, 10, 15, 30, 60, 120]; const step = steps.find(s => s * this.pps >= 70) || 300;
    c.font = '11px Segoe UI'; c.textBaseline = 'middle';
    for (let s = 0; s <= this.dur + step; s += step){
      const x = this.X(s); c.fillStyle = '#8a90a0'; c.fillRect(x, 16, 1, 10); c.fillText(fmtRuler(s), x + 4, 10);
      for (let k = 1; k < 5; k++){ const xx = this.X(s + step * k / 5); c.fillStyle = '#3a3d46'; c.fillRect(xx, 21, 1, 5); }
    }
    // pistas
    this.tracks.forEach((tr, ti) => {
      const { y, h } = rows[ti];
      c.fillStyle = ti % 2 ? '#17181d' : '#191a1f'; c.fillRect(0, y - 3, W, h + 6);
      (tr.items || []).forEach((it, ii) => {
        const x0 = this.X(it.start), x1 = Math.max(x0 + 3, this.X(it.end)), w = x1 - x0;
        const sel = this.sel && this.sel.ti === ti && this.sel.ii === ii;
        c.save(); rr(c, x0, y, w, h, 7); c.clip();
        c.fillStyle = it.color || tr.color || '#3d7be0'; c.fillRect(x0, y, w, h);
        if (it.film){ this.drawFilm(c, it, x0, x1, y + 16, h - 16); }
        if (it.peaks){ this.drawPeaks(c, it, x0, x1, y + (tr.kind === 'video' ? 16 : 14), h - (tr.kind === 'video' ? 16 : 16)); }
        c.fillStyle = 'rgba(0,0,0,.28)'; c.fillRect(x0, y, w, 15);
        c.fillStyle = '#fff'; c.font = '600 11px Segoe UI'; c.textBaseline = 'middle';
        c.fillText(it.label || '', x0 + 6, y + 8);
        c.restore();
        if (sel){
          c.strokeStyle = '#f7c948'; c.lineWidth = 2.5; rr(c, x0 + 1, y + 1, w - 2, h - 2, 7); c.stroke();
          if (it.trimmable){ c.fillStyle = '#f7c948'; rr(c, x0 - 1, y, 8, h, 3); c.fill(); rr(c, x1 - 7, y, 8, h, 3); c.fill();
            c.fillStyle = '#5a4300'; c.fillRect(x0 + 2, y + h / 2 - 7, 2, 14); c.fillRect(x1 - 4, y + h / 2 - 7, 2, 14); }
        }
      });
    });
    // dónde caerá el efecto que se está arrastrando
    if (this.dropT != null){ const dx = this.X(this.dropT); c.fillStyle = '#f7c948'; c.fillRect(dx - 1.5, 0, 3, H);
      c.font = '700 11px Segoe UI'; c.fillText('Soltar aquí · ' + fmtRuler(Math.round(this.dropT * 10) / 10), dx + 6, 14); }
    // cabezal
    const px = this.X(this.t);
    c.fillStyle = '#fff'; c.fillRect(px - 1, 0, 2, H);
    c.beginPath(); c.moveTo(px - 7, 0); c.lineTo(px + 7, 0); c.lineTo(px + 7, 12); c.lineTo(px, 19); c.lineTo(px - 7, 12); c.closePath(); c.fill();
  }
  drawFilm(c, it, x0, x1, y, h){
    const im = this.img(it.film.url); if (!im) return;
    const fw = im.naturalWidth / it.film.count, fh = im.naturalHeight, tw = h * fw / fh;
    for (let x = x0; x < x1; x += tw){
      const st = it.srcStart + (x - x0) / this.pps, idx = clamp(Math.floor(st / it.film.interval), 0, it.film.count - 1);
      c.drawImage(im, idx * fw, 0, fw, fh, x, y, tw, h);
    }
  }
  drawPeaks(c, it, x0, x1, y, h){
    const p = it.peaks, mid = y + h / 2; c.fillStyle = it.wave || 'rgba(255,255,255,.75)';
    for (let x = Math.max(x0, this.wrap.scrollLeft - 10); x < Math.min(x1, this.wrap.scrollLeft + this.wrap.clientWidth + 10); x += 2){
      const st = it.srcStart + (x - x0) / this.pps, v = p.data[Math.floor(st * p.rate)] || 0, hh = Math.max(1, v * h * .9);
      c.fillRect(x, mid - hh / 2, 1.4, hh);
    }
  }
}
function rr(c, x, y, w, h, r){ r = Math.min(r, w / 2, h / 2); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
const fmtRuler = s => { const m = Math.floor(s / 60), x = s - m * 60; return m ? `${m}:${String(Math.floor(x)).padStart(2, '0')}` : (x % 1 ? x.toFixed(1) : x) + 's'; };

/* ======================= utilidades de UI ======================= */
function dropzone(el, { accept, multiple, onFiles }){
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = accept || ''; inp.multiple = !!multiple; inp.hidden = true;
  el.appendChild(inp);
  el.addEventListener('click', e => { if (e.target !== inp) inp.click(); });
  inp.onchange = () => { if (inp.files.length) onFiles([...inp.files]); inp.value = ''; };
  el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('over'); });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('over'); const f = [...e.dataTransfer.files]; if (f.length) onFiles(multiple ? f : [f[0]]); });
}
/** Caja de progreso para un trabajo: devuelve {set(p,msg), done(), fail(msg)} */
function jobBox(container, title){
  const d = document.createElement('div'); d.className = 'job';
  d.innerHTML = `<b>${esc(title)}</b><div class="muted msg">Iniciando…</div><div class="progress"><div></div></div>`;
  container.appendChild(d);
  return {
    el: d,
    set(p, msg){ d.querySelector('.progress div').style.width = Math.round(p * 100) + '%'; if (msg) d.querySelector('.msg').textContent = msg; },
    done(msg){ this.set(1, msg || 'Listo'); setTimeout(() => d.remove(), 1200); },
    fail(msg){ d.querySelector('.msg').textContent = msg; d.querySelector('.msg').style.color = 'var(--err)'; d.querySelector('.progress').remove(); setTimeout(() => d.remove(), 9000); },
  };
}
/** Sube un archivo y ejecuta un trabajo del servidor mostrando el avance. */
async function uploadAndRun(file, container, title, startJob){
  const box = jobBox(container, title);
  try {
    const up = await VL.upload(file, p => box.set(p * .3, `Subiendo… ${Math.round(p * 100)}%`));
    const { job } = await startJob(up);
    const res = await VL.waitJob(job, (p, m) => box.set(.3 + p * .7, m));
    box.done(); return { up, res };
  } catch (e){ box.fail(e.message); throw e; }
}

/* ======================= exportar (render HyperFrames) ======================= */
function exportModal(){
  let bg = $('exportModal');
  if (!bg){
    bg = document.createElement('div'); bg.className = 'modal-bg'; bg.id = 'exportModal';
    bg.innerHTML = `<div class="modal"><h3 id="exTitle">Exportando video</h3><div class="muted" id="exMsg">Preparando…</div>
      <div class="progress"><div id="exBar"></div></div><div class="muted" id="exPct" style="font-size:12px">0%</div>
      <div id="exDone" style="display:none"><video id="exVideo" controls playsinline></video>
      <div class="row" style="margin-top:14px"><a class="btn pri grow" id="exDl" download><i data-lucide="download"></i> Descargar MP4</a><button class="btn" id="exClose">Cerrar</button></div></div>
      <div class="row" id="exWaitRow" style="margin-top:14px"><span class="muted" style="font-size:12px;flex:1">HyperFrames renderiza cuadro por cuadro. Puedes cambiar de pestaña.</span></div></div>`;
    document.body.appendChild(bg);
    $('exClose').onclick = () => { bg.classList.remove('on'); $('exVideo').pause(); };
  }
  return bg;
}
async function exportVideo(project, quality, name){
  const bg = exportModal(); bg.classList.add('on');
  $('exDone').style.display = 'none'; $('exWaitRow').style.display = ''; $('exTitle').textContent = 'Exportando video';
  const set = (p, m) => { $('exBar').style.width = Math.round(p * 100) + '%'; $('exPct').textContent = Math.round(p * 100) + '%'; if (m) $('exMsg').textContent = m; };
  set(0, 'Preparando…');
  try {
    const { job } = await VL.api('/api/render', { project, quality });
    const res = await VL.waitJob(job, set);
    set(1, `Listo · ${(res.size / 1048576).toFixed(1)} MB`);
    $('exTitle').textContent = '¡Tu video está listo!';
    $('exVideo').src = res.file; $('exDl').href = res.file; $('exDl').download = VL.safeName(name || 'StudioX') + '.mp4';
    $('exDone').style.display = ''; $('exWaitRow').style.display = 'none';
  } catch (e){ $('exTitle').textContent = 'No se pudo exportar'; $('exMsg').textContent = e.message; $('exMsg').style.color = 'var(--err)'; $('exDone').style.display = 'none';
    $('exWaitRow').innerHTML = '<button class="btn" onclick="document.getElementById(\'exportModal\').classList.remove(\'on\')">Cerrar</button>'; }
}


/* ======================= panel de subtítulos (estilos, animaciones, resaltado, plantillas) ======================= */
const CAP_LOOKS = [
  ['tiktok','TikTok'], ['impacto','Impacto'], ['caja','Caja'], ['karaoke','Karaoke'], ['neon','Neón'], ['burbuja','Burbuja'],
  ['degradado','Degradado'], ['sombra3d','Sombra 3D'], ['comic','Cómic'], ['etiqueta','Stickers'], ['minimal','Minimal'], ['cine','Cine'],
  ['clasico','Clásico'], ['none','Sin texto']];
const CAP_ANIMS = [['auto','Automática (según estilo)'], ['pop','Pop'], ['rebote','Rebote'], ['subir','Subir'], ['bajar','Bajar'], ['fundido','Fundido'],
  ['zoom','Zoom'], ['desenfoque','Desenfoque'], ['giro','Giro'], ['deslizar','Deslizar'], ['ola','Ola (palabra tras palabra)'],
  ['palabra','Aparece cada palabra al decirla'], ['maquina','Máquina de escribir'], ['ninguna','Sin animación']];
const CAP_HIS = [['auto','Automático (según estilo)'], ['color','Color'], ['caja','Caja detrás'], ['escala','Crece + color'], ['subrayado','Subrayado'],
  ['brillo','Brillo neón'], ['relleno','Se pinta (karaoke)'], ['ninguno','Sin resaltar']];
const CAP_OUTS = [['fundido','Fundido'], ['zoom','Zoom'], ['subir','Sube y se va'], ['ninguna','Corte']];
const CAP_FONTS = ['Montserrat','Poppins','Archivo Black','Oswald','League Gothic','Inter','Outfit','Nunito','Roboto','Lato','Playfair Display','EB Garamond','Space Mono'];
const CAP_TEMPLATES = [
  { name:'Viral amarillo', v:{ capStyle:'tiktok', capAnim:'pop', capHi:'escala', capMode:'grupos', chunk:2, font:'Montserrat', text:'#ffffff', highlight:'#ffe14d', capKeyword:true, upper:true } },
  { name:'Rojo impacto', v:{ capStyle:'impacto', capAnim:'zoom', capHi:'color', capMode:'grupos', chunk:2, font:'Archivo Black', text:'#ffffff', highlight:'#ff2d3d', capKeyword:false, upper:true } },
  { name:'Karaoke', v:{ capStyle:'karaoke', capAnim:'subir', capHi:'relleno', capMode:'linea', font:'Poppins', text:'#ffffff', highlight:'#ff3d6e', upper:false } },
  { name:'Neón', v:{ capStyle:'neon', capAnim:'fundido', capHi:'brillo', capMode:'grupos', chunk:3, font:'Outfit', text:'#ffffff', highlight:'#ff3df2', upper:true } },
  { name:'Caja TikTok', v:{ capStyle:'caja', capAnim:'pop', capHi:'caja', capMode:'grupos', chunk:3, font:'Montserrat', text:'#ffffff', box:'#ff3d6e', upper:true } },
  { name:'Stickers', v:{ capStyle:'etiqueta', capAnim:'palabra', capHi:'caja', capMode:'grupos', chunk:3, font:'Archivo Black', text:'#ffffff', box:'#7c5cff', highlight:'#ff3d6e', upper:true } },
  { name:'Cómic', v:{ capStyle:'comic', capAnim:'giro', capHi:'escala', capMode:'grupos', chunk:2, font:'Archivo Black', highlight:'#ff2d3d', upper:true } },
  { name:'Degradado', v:{ capStyle:'degradado', capAnim:'rebote', capHi:'escala', capMode:'grupos', chunk:2, font:'Montserrat', highlight:'#ffe14d', accent:'#ff3d6e', upper:true } },
  { name:'Sombra 3D', v:{ capStyle:'sombra3d', capAnim:'pop', capHi:'escala', capMode:'grupos', chunk:2, font:'Poppins', text:'#ffffff', highlight:'#7c5cff', upper:true } },
  { name:'Burbuja', v:{ capStyle:'burbuja', capAnim:'pop', capHi:'color', capMode:'grupos', chunk:4, font:'Nunito', text:'#ffffff', highlight:'#ffe14d', upper:false } },
  { name:'Máquina', v:{ capStyle:'clasico', capAnim:'maquina', capHi:'color', capMode:'linea', font:'Space Mono', text:'#ffffff', highlight:'#22d3b5', upper:false } },
  { name:'Cine elegante', v:{ capStyle:'cine', capAnim:'desenfoque', capHi:'ninguno', capMode:'linea', font:'Playfair Display', text:'#ffffff', upper:false, capY:84 } },
  { name:'Minimal', v:{ capStyle:'minimal', capAnim:'fundido', capHi:'subrayado', capMode:'linea', font:'Inter', text:'#ffffff', highlight:'#22d3b5', upper:false } },
];
const opts = (list, sel) => list.map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${l}</option>`).join('');
class Captions {
  constructor(el, { defaults = {}, onChange } = {}){
    this.el = el; this.onChange = onChange || (() => {});
    const d = Object.assign({ capStyle:'tiktok', capAnim:'auto', capHi:'auto', capOut:'fundido', capMode:'grupos', chunk:3, font:'Montserrat',
      capY:72, capSize:80, text:'#ffffff', highlight:'#ff2d3d', box:'#ff3d6e', accent:'#ffe14d', upper:true, capKeep:false, capKeyword:false }, defaults);
    el.innerHTML = `
      <div class="section-t" style="margin-top:4px">Plantillas virales</div>
      <div class="tpl-grid">${CAP_TEMPLATES.map((t, i) => `<button class="tpl" data-i="${i}">${t.name}</button>`).join('')}</div>
      <div class="section-t">Estilo del texto</div>
      <div class="cap-gallery">${CAP_LOOKS.map(([v, l]) => `<button class="capcard" data-v="${v}"><span class="cp cp-${v}">${v === 'none' ? '—' : 'Hola <b>tú</b>'}</span><small>${l}</small></button>`).join('')}</div>
      <div class="grid2">
        <div><label>Animación de entrada</label><select data-k="capAnim">${opts(CAP_ANIMS)}</select></div>
        <div><label>Resaltar palabra</label><select data-k="capHi">${opts(CAP_HIS)}</select></div>
        <div><label>Salida</label><select data-k="capOut">${opts(CAP_OUTS)}</select></div>
        <div><label>Mostrar</label><select data-k="capMode"><option value="grupos">Por grupos de palabras</option><option value="linea">Línea completa</option></select></div>
        <div><label>Palabras por grupo</label><select data-k="chunk"><option>1</option><option>2</option><option>3</option><option>4</option><option>5</option></select></div>
        <div><label>Fuente</label><select data-k="font">${CAP_FONTS.map(f => `<option>${f}</option>`).join('')}</select></div>
        <div><label>Texto</label><input type="color" data-k="text"></div>
        <div><label>Resaltado</label><input type="color" data-k="highlight"></div>
        <div><label>Caja / sticker</label><input type="color" data-k="box"></div>
        <div><label>Palabra clave</label><input type="color" data-k="accent"></div>
      </div>
      <label>Tamaño: <b data-v="capSize"></b></label><input type="range" min="36" max="160" data-k="capSize">
      <label>Altura en pantalla: <b data-v="capY"></b></label><input type="range" min="8" max="92" data-k="capY">
      <div class="chips-row">
        <label class="chk"><input type="checkbox" data-k="upper"> MAYÚSCULAS</label>
        <label class="chk"><input type="checkbox" data-k="capKeyword"> Agrandar palabra clave</label>
        <label class="chk"><input type="checkbox" data-k="capKeep"> Dejar pintadas las palabras dichas</label>
      </div>`;
    el.querySelectorAll('[data-k]').forEach(x => x.addEventListener('input', () => { this.labels(); this.onChange(this.get()); }));
    el.querySelectorAll('.capcard').forEach(b => b.onclick = () => { this.look = b.dataset.v; this.mark(); this.onChange(this.get()); });
    el.querySelectorAll('.tpl').forEach(b => b.onclick = () => { this.set(CAP_TEMPLATES[b.dataset.i].v); this.onChange(this.get());
      toast('Plantilla aplicada: ' + CAP_TEMPLATES[b.dataset.i].name, 'ok'); });
    this.set(d);
  }
  mark(){ this.el.querySelectorAll('.capcard').forEach(b => b.classList.toggle('on', b.dataset.v === this.look)); }
  labels(){ const v = this.get(); this.el.querySelector('[data-v=capSize]').textContent = v.capSize + 'px'; this.el.querySelector('[data-v=capY]').textContent = Math.round(v.capY) + '%';
    this.el.style.setProperty('--cp-text', v.text); this.el.style.setProperty('--cp-hi', v.highlight); this.el.style.setProperty('--cp-box', v.box); this.el.style.setProperty('--cp-acc', v.accent); }
  get(){
    const o = { capStyle:this.look };
    this.el.querySelectorAll('[data-k]').forEach(x => { o[x.dataset.k] = x.type === 'checkbox' ? x.checked : (x.type === 'range' || x.dataset.k === 'chunk') ? +x.value : x.value; });
    return o;
  }
  set(v){
    if (v.capStyle) this.look = v.capStyle;
    for (const [k, val] of Object.entries(v)){ const x = this.el.querySelector(`[data-k="${k}"]`); if (!x) continue; if (x.type === 'checkbox') x.checked = !!val; else x.value = val; }
    this.mark(); this.labels();
  }
}


/* ======================= biblioteca de efectos (estilo CapCut / Premiere) ======================= */
const FX_CATS = [['pop','Populares'], ['cam','Zoom y cámara'], ['ritmo','Al ritmo'], ['luz','Luz y brillo'], ['retro','Retro y cine'], ['fade','Inicio y final'], ['tr','Transiciones']];
const FX = [
  { id:'zoom_golpe', name:'Zoom de golpe', cat:'cam', d:1.2, focus:true, pv:'zoomhit', desc:'Acerca la imagen de golpe y la mantiene. Ideal en la palabra más fuerte.' },
  { id:'zoom_suave', name:'Zoom suave', cat:'cam', d:2, focus:true, pv:'zoomin', desc:'Entra acercándose suave y vuelve al final.' },
  { id:'zoom_diamante', name:'Zoom diamante', cat:'cam', d:1.2, focus:true, pv:'diamond', desc:'Acercamiento con giro leve, muy usado en edits.' },
  { id:'zoom_rebote', name:'Zoom rebote', cat:'cam', d:1, focus:true, pv:'bounce', desc:'Golpe de zoom que rebota como un resorte.' },
  { id:'zoom_entrada', name:'Zoom de entrada', cat:'cam', d:.8, focus:true, pv:'zoomout', desc:'Empieza muy cerca y se abre. Perfecto al inicio de una parte.' },
  { id:'ken_burns', name:'Ken Burns', cat:'cam', d:4, focus:true, pv:'kenburns', desc:'Acercamiento lento y continuo, da sensación de cine.' },
  { id:'alejar', name:'Alejar lento', cat:'cam', d:3, focus:true, pv:'zoomout', desc:'Se aleja despacio, bueno para finales.' },
  { id:'sacudida', name:'Sacudida', cat:'cam', d:.6, pv:'shake', desc:'Vibración rápida de cámara para un golpe o un drop.' },
  { id:'terremoto', name:'Terremoto', cat:'cam', d:1, pv:'quake', desc:'Sacudida fuerte con giro, para momentos intensos.' },
  { id:'giro', name:'Giro', cat:'cam', d:.8, focus:true, pv:'spin', desc:'Entra girando y se acomoda.' },
  { id:'paneo', name:'Paneo', cat:'cam', d:3, pv:'pan', desc:'La cámara se desliza de lado a lado.' },
  { id:'respirar', name:'Respirar', cat:'cam', d:4, focus:true, pv:'breathe', desc:'Zoom suave que va y viene, como respirando.' },
  { id:'zoom_ritmo', name:'Zoom al ritmo', cat:'ritmo', d:6, focus:true, pv:'beatzoom', desc:'Un golpe de zoom en cada golpe de la música (detectados solos).' },
  { id:'sacudida_ritmo', name:'Sacudida al ritmo', cat:'ritmo', d:6, pv:'shake', desc:'Sacude la cámara en cada golpe de la música.' },
  { id:'flash_ritmo', name:'Destello al ritmo', cat:'ritmo', d:6, color:true, pv:'beatflash', desc:'Destellos de luz sincronizados con la música.' },
  { id:'estrobo', name:'Estrobo', cat:'ritmo', d:1, color:true, pv:'strobe', desc:'Parpadeo rápido de discoteca.' },
  { id:'flash', name:'Flash', cat:'luz', d:.5, color:true, pv:'flash', desc:'Destello que se desvanece. Clásico para cortes y golpes.' },
  { id:'explosion', name:'Explosión', cat:'luz', d:.8, focus:true, pv:'explode', desc:'Flash + zoom + sacudida al mismo tiempo.' },
  { id:'brillo_sonado', name:'Brillo soñado', cat:'luz', d:3, pv:'dreamy', desc:'Luz suave y brillante en el centro, look de ensueño.' },
  { id:'brillo_intenso', name:'Brillo intenso', cat:'luz', d:2, color:true, pv:'glow', desc:'Brillo de color que late con fuerza.' },
  { id:'luz_calida', name:'Luz cálida', cat:'luz', d:3, pv:'warm', desc:'Tono naranja de atardecer encima del video.' },
  { id:'destello', name:'Destello de luz', cat:'luz', d:1.2, pv:'leak', desc:'Una franja de luz cruza la pantalla.' },
  { id:'rayo', name:'Rayo', cat:'luz', d:1, pv:'lightning', desc:'Destellos azules irregulares como un relámpago.' },
  { id:'halo', name:'Halo', cat:'luz', d:3, pv:'halo', desc:'Centro iluminado y bordes oscuros.' },
  { id:'vhs', name:'VHS', cat:'retro', d:3, pv:'vhs', desc:'Líneas y colores de cinta antigua.' },
  { id:'cine', name:'Barras de cine', cat:'retro', d:4, pv:'bars', desc:'Franjas negras arriba y abajo que entran y salen.' },
  { id:'vineta', name:'Viñeta', cat:'retro', d:4, pv:'vignette', desc:'Oscurece los bordes para centrar la mirada.' },
  { id:'grano', name:'Grano de película', cat:'retro', d:4, pv:'grain', desc:'Textura de película analógica.' },
  { id:'bn', name:'Blanco y negro', cat:'retro', d:3, pv:'bw', desc:'Quita el color en ese tramo.' },
  { id:'sepia', name:'Sepia', cat:'retro', d:3, pv:'sepia', desc:'Tono de foto antigua.' },
  { id:'duotono', name:'Duotono', cat:'retro', d:3, color:true, pv:'duo', desc:'Pinta el video con dos colores.' },
  { id:'color', name:'Filtro de color', cat:'retro', d:3, color:true, pv:'tint', desc:'Tiñe el video del color que elijas.' },
  { id:'glitch', name:'Glitch', cat:'retro', d:.8, color:true, pv:'glitch', desc:'Fallo digital con barras y saltos.' },
  { id:'fundido_entrada', name:'Aparecer desde negro', cat:'fade', d:1, pv:'fadein', desc:'El video aparece desde negro. Ponlo al inicio.' },
  { id:'fundido_negro', name:'Fundido a negro', cat:'fade', d:1.2, pv:'fadeout', desc:'Se va a negro. Ponlo al final.' },
];
const TRANS = [['flash','Flash blanco','flash'], ['zoom','Zoom punch','zoomhit'], ['suave','Zoom suave','zoomin'], ['barrido','Barrido (whip)','whip'],
  ['deslizar','Deslizar arriba','slideup'], ['giro','Giro','spin'], ['sacudida','Sacudida','shake'], ['glitch','Glitch','glitch'], ['luz','Luz cálida','leak'],
  ['parpadeo','Parpadeo','strobe'], ['color','Destello de color','flash'], ['negro','Fundido a negro','fadeout'], ['corte','Corte directo','none'], ['aleatorio','Variado','diamond']];
const POPULAR = ['zoom_golpe','flash','zoom_ritmo','sacudida','brillo_sonado','zoom_diamante','explosion','destello','vhs','glitch','cine','brillo_intenso'];
const fxById = id => FX.find(f => f.id === id);
class FxLibrary {
  constructor(el, { onAdd } = {}){
    this.el = el; this.onAdd = onAdd; this.cat = 'pop'; this.q = '';
    el.innerHTML = `<div class="fx-search"><i data-lucide="search"></i><input type="text" placeholder="Buscar efectos: zoom, brillo, flash…"></div>
      <div class="fx-cats">${FX_CATS.map(([v, l]) => `<button data-c="${v}">${l}</button>`).join('')}</div>
      <div class="fx-tip"><i data-lucide="mouse-pointer-2"></i> Arrastra un efecto a la línea de tiempo y suéltalo donde quieras. Las transiciones se sueltan sobre un corte.</div>
      <div class="fx-grid"></div>`;
    el.querySelector('input').oninput = e => { this.q = e.target.value.trim().toLowerCase(); this.render(); };
    el.querySelectorAll('.fx-cats button').forEach(b => b.onclick = () => { this.cat = b.dataset.c; this.render(); });
    this.render();
  }
  items(){
    const tr = TRANS.map(([id, name, pv]) => ({ id:'tr:' + id, name, cat:'tr', pv, desc:'Transición: suéltala sobre un corte.' }));
    const all = FX.map(f => ({ ...f, id:'fx:' + f.id })).concat(tr);
    if (this.q) return all.filter(f => (f.name + ' ' + f.desc).toLowerCase().includes(this.q));
    if (this.cat === 'pop') return POPULAR.map(id => all.find(f => f.id === 'fx:' + id));
    return all.filter(f => f.cat === this.cat);
  }
  render(){
    this.el.querySelectorAll('.fx-cats button').forEach(b => b.classList.toggle('on', !this.q && b.dataset.c === this.cat));
    const g = this.el.querySelector('.fx-grid');
    const list = this.items();
    g.innerHTML = list.length ? list.map(f => `<div class="fxcard" draggable="true" data-id="${f.id}" title="${esc(f.desc)}">
      <div class="fxthumb pv-${f.pv}"><div class="img"></div><div class="ov"></div><div class="ov2"></div><button class="fxadd" title="Añadir en el cabezal"><i data-lucide="plus"></i></button></div>
      <span>${f.name}</span></div>`).join('') : '<div class="empty">No encontré efectos con ese nombre.</div>';
    g.querySelectorAll('.fxcard').forEach(c => {
      c.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', c.dataset.id); e.dataTransfer.effectAllowed = 'copy'; c.classList.add('dragging'); });
      c.addEventListener('dragend', () => c.classList.remove('dragging'));
      c.querySelector('.fxadd').onclick = e => { e.stopPropagation(); this.onAdd && this.onAdd(c.dataset.id); };
    });
  }
}

/* ======================= herramientas (pestañas de abajo) ======================= */
function tools(onChange){
  document.querySelectorAll('.tool').forEach(b => b.onclick = () => {
    document.querySelectorAll('.tool').forEach(x => x.classList.toggle('on', x === b));
    document.querySelectorAll('.nle-panel .pane').forEach(p => p.classList.toggle('on', p.id === 'pane-' + b.dataset.tool));
    $('panelTitle').textContent = b.dataset.title || b.textContent.trim();
    onChange && onChange(b.dataset.tool);
  });
}
function showTool(name){ const b = document.querySelector(`.tool[data-tool="${name}"]`); if (b) b.click(); }

const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

return { Preview, Timeline, Captions, CAP_TEMPLATES, FxLibrary, FX, TRANS, fxById, dropzone, jobBox, uploadAndRun, exportVideo, tools, showTool, debounce };
})();
