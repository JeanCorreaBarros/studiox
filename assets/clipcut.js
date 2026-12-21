/* StudioX · ClipCut: momentos virales automáticos de un video largo */
(() => {
const { $, esc, toast } = VL;
const STORE = 'sx_clipcut_v1';
let R = null;   // último resultado

function opts(){
  return { clips:+$('clips').value, length:+$('length').value, format:$('format').value, frame:$('frame').value,
    whisper:$('whisper').value === '1', language:$('language').value, model:'base' };
}
async function run(payload, title){
  const box = SX.jobBox($('jobs'), title);
  $('go').disabled = true;
  try {
    const { job } = await VL.api('/api/clipcut', { ...opts(), ...payload });
    const res = await VL.waitJob(job, (p, m) => box.set(p, m));
    box.done(); show(res);
    try { localStorage.setItem(STORE, JSON.stringify(res)); } catch {}
    toast(`${res.clips.length} clips listos.`, 'ok');
  } catch (e){ box.fail(e.message); toast(e.message, 'err'); }
  finally { $('go').disabled = false; }
}
$('go').onclick = () => {
  const url = $('url').value.trim();
  if (!/^https?:\/\//i.test(url)) return toast('Pega un link completo (que empiece por https://).', 'err');
  run({ url }, 'Analizando el link');
};
$('url').addEventListener('keydown', e => { if (e.key === 'Enter') $('go').click(); });
SX.dropzone($('drop'), { accept:'video/*', onFiles: async f => {
  const box = SX.jobBox($('jobs'), f[0].name);
  try { const up = await VL.upload(f[0], p => box.set(p, `Subiendo… ${Math.round(p * 100)}%`)); box.done(); run({ upload:up.id }, f[0].name); }
  catch (e){ box.fail(e.message); }
} });

const num = n => n == null ? '' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' M' : n >= 1e3 ? Math.round(n / 1e3) + ' mil' : String(n);
function show(res){
  R = res; $('results').style.display = '';
  const m = res.meta || {};
  $('title').textContent = m.title || 'Tu video';
  const st = [];
  if (m.uploader) st.push(`<i data-lucide="user"></i>${esc(m.uploader)}`);
  if (m.views) st.push(`<i data-lucide="eye"></i>${num(m.views)} vistas`);
  if (m.likes) st.push(`<i data-lucide="heart"></i>${num(m.likes)}`);
  if (m.comments) st.push(`<i data-lucide="message-square"></i>${num(m.comments)}`);
  st.push(`<i data-lucide="clock"></i>${VL.fmt(res.duration)}`);
  $('stats').innerHTML = st.join(' &nbsp; ');
  const used = [res.signals.heatmap && 'lo más repetido de YouTube', 'energía del audio', res.signals.whisper && 'lo que se dice', 'cambios de plano'].filter(Boolean);
  $('stats').title = 'Señales usadas: ' + used.join(', ');
  const cls = { cuadrado:'sq', horizontal:'hz' }[opts().format] || '';
  $('clipList').innerHTML = res.clips.map((c, i) => `<div class="clip ${cls}" data-i="${i}">
    <video src="${c.url}" poster="${c.thumb}" controls preload="none" playsinline></video>
    <div class="b">
      <div class="top"><span class="score">${c.score}<small>/100</small></span><b>Clip ${c.n}</b><span class="tm">${VL.fmt(c.start)}–${VL.fmt(c.end)} · ${c.dur} s</span></div>
      ${c.hook ? `<div class="hook">“${esc(c.hook)}”</div>` : ''}
      <div class="why">${c.why.map(([ic, t]) => `<span><i data-lucide="${ic}"></i>${esc(t)}</span>`).join('')}</div>
      <div class="acts">
        <a class="btn" href="${c.url}" download="ClipCut_${c.n}.mp4"><i data-lucide="download"></i> Descargar</a>
        <button class="btn pri edit"><i data-lucide="mic-vocal"></i> Editar</button>
      </div>
    </div></div>`).join('');
  $('clipList').querySelectorAll('.clip').forEach(el => {
    const c = res.clips[+el.dataset.i];
    el.querySelector('.edit').onclick = async () => {
      try { const { upload } = await VL.api('/api/clipcut/to-reel', { run:res.run, file:c.file });
        location.href = `reel.html?upload=${upload}&name=${encodeURIComponent(`Clip ${c.n} · ${(m.title || '').slice(0, 40)}`)}`; }
      catch (e){ toast(e.message, 'err'); }
    };
  });
  drawCurve();
  $('results').scrollIntoView({ behavior:'smooth', block:'start' });
}
function drawCurve(){
  if (!R) return;
  const cv = $('curve'), dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight, c = cv.getContext('2d');
  cv.width = W * dpr; cv.height = H * dpr; c.scale(dpr, dpr); c.clearRect(0, 0, W, H);
  const d = R.curve, D = R.duration, X = t => t / D * W;
  c.fillStyle = 'rgba(255,61,110,.22)';
  R.clips.forEach(k => { c.fillRect(X(k.start), 0, X(k.end) - X(k.start), H); });
  c.fillStyle = '#ff3d6e'; c.font = '700 11px Segoe UI';
  R.clips.forEach(k => c.fillText(k.n, X(k.start) + 4, 13));
  c.beginPath(); c.moveTo(0, H);
  d.forEach((v, i) => c.lineTo(X(i + .5), H - 6 - v * (H - 20)));
  c.lineTo(W, H); c.closePath();
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(247,201,72,.55)'); g.addColorStop(1, 'rgba(247,201,72,.03)');
  c.fillStyle = g; c.fill();
  c.strokeStyle = '#f7c948'; c.lineWidth = 1.5; c.beginPath();
  d.forEach((v, i) => { const x = X(i + .5), y = H - 6 - v * (H - 20); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke();
}
$('curve').onclick = e => {
  if (!R) return;
  const t = e.offsetX / $('curve').clientWidth * R.duration;
  const k = R.clips.find(c => t >= c.start && t <= c.end);
  if (k){ const v = document.querySelector(`.clip[data-i="${R.clips.indexOf(k)}"] video`); v.scrollIntoView({ behavior:'smooth', block:'center' }); v.play(); }
  else toast(`Momento ${VL.fmt(t)}: puntaje ${Math.round((R.curve[Math.floor(t)] || 0) * 100)}/100 (no se eligió como clip).`);
};
addEventListener('resize', drawCurve);
try { const old = JSON.parse(localStorage.getItem(STORE) || 'null'); if (old && old.clips) show(old); } catch {}
})();
