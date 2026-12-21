/* StudioX · tutoriales animados de Inicio: una mini ventana de la app donde un cursor hace cada paso de verdad. */
(() => {
/* ---------- piezas de la mini interfaz (posiciones en % de la ventana) ---------- */
const P = (x, y, w, h) => `left:${x}%;top:${y}%;${w != null ? `width:${w}%;` : ''}${h != null ? `height:${h}%;` : ''}`;
const el = (id, cls, pos, inner = '', extra = '') => `<div data-k="${id}" class="m ${cls}" style="${pos}${extra}">${inner}</div>`;
const ic = n => `<i data-lucide="${n}"></i>`;
const drop = (id, x, y, w, h, t, s = '') => el(id, 'mdrop', P(x, y, w, h), `${ic('upload')}<b>${t}</b>${s ? `<span>${s}</span>` : ''}`);
const file = (id, label, icon, x, y) => el(id, 'mfile hide', P(x, y), `${ic(icon)}${label}`);
const btn = (id, label, x, y, cls = '', icon = '') => el(id, 'mbtn ' + cls, P(x, y), `${icon ? ic(icon) : ''}${label}`);
const inp = (id, x, y, w, ph = '') => el(id, 'minp', P(x, y, w), `<span class="tx"></span><span class="ph">${ph}</span>`);
const bar = (id, x, y, w, label = '') => el(id, 'mbar hide', P(x, y, w), `<div class="fill"></div><span>${label}</span>`);
const card = (id, x, y, w, h, inner, cls = '') => el(id, 'mcard hide ' + cls, P(x, y, w, h), inner);
const phone = (id, x, y, w, h, inner, bg) => el(id, 'mphone', P(x, y, w, h), inner, bg ? `background:${bg};` : '');
const wave = (id, x, y, w, h, cls = '') => el(id, 'mwave hide ' + cls, P(x, y, w, h), Array.from({ length: 34 }, (_, i) => `<i style="height:${20 + Math.abs(Math.sin(i * 1.7) * 70 + (i % 5) * 4)}%"></i>`).join(''));
const film = (id, x, y, w, h) => el(id, 'mfilm hide', P(x, y, w, h), Array.from({ length: 9 }, () => '<i></i>').join(''));
const chip = (id, label, x, y, cls = '') => el(id, 'mchip hide ' + cls, P(x, y), label);
const line = (id, x, y, w, t, time = '') => el(id, 'mline hide', P(x, y, w), `${time ? `<em>${time}</em>` : ''}<span>${t}</span>`);
const done = (id, x, y, t) => el(id, 'mdone hide', P(x, y), `${ic('circle-check')}${t}`);

/* ---------- guiones (acciones: m=mover cursor, c=clic, s=mostrar, h=ocultar, t=escribir, d=arrastrar, f=llenar barra, k=marcar, w=esperar) ---------- */
const T = {
  lyric: [
    { t:'Sube tu canción o pega un link de YouTube', html:
        drop('dz', 6, 12, 50, 46, 'Arrastra tu canción', 'MP3, WAV, M4A') + inp('url', 6, 66, 50, 'o pega un link de YouTube…') +
        file('f', 'Bajo_la_luna.mp3', 'music', 72, 70) + wave('wv', 6, 14, 50, 40) + done('ok', 62, 20, 'Audio listo · 3:12') + chip('tt', 'Bajo la luna — Tu Banda', 62, 34),
      a:[['w',300],['m',80,78],['w',500],['c'],['d','f',22,32],['w',500],['h','f'],['h','dz'],['s','wv'],['s','ok'],['w',300],['s','tt'],['w',1600]] },
    { t:'Pega la letra y Whisper la sincroniza sola', html:
        el('ta', 'mta', P(5, 10, 46, 70), '<span class="tx"></span>') + btn('wh', 'Sincronizar con Whisper', 56, 10, 'pri', 'sparkles') +
        line('l1', 56, 28, 40, 'Bajo la luna', '0:12.4') + line('l2', 56, 40, 40, 'bailo contigo', '0:15.1') + line('l3', 56, 52, 40, 'hasta el final', '0:18.0') +
        bar('pb', 56, 70, 40, 'Escuchando la canción…'),
      a:[['m',20,30],['c'],['t','ta','Bajo la luna\nbailo contigo\nhasta el final'],['w',400],['m',70,15],['w',300],['c','wh'],['s','pb'],['f','pb',1300],['s','l1'],['w',250],['s','l2'],['w',250],['s','l3'],['k','l2'],['w',1500]] },
    { t:'Elige fondo y estilo, y exporta el video', html:
        phone('ph', 6, 8, 34, 84, '<div class="lyr2"><b data-k="w1" class="m">Bajo la luna</b></div>', 'linear-gradient(170deg,#ff8a5c,#b0306a 50%,#1d1033)') +
        chip('s1', 'Karaoke', 46, 12, 'show') + chip('s2', 'Neón', 62, 12, 'show') + chip('s3', 'Cine', 76, 12, 'show') +
        chip('b1', '🖼 Foto de fondo', 46, 30, 'show') + chip('b2', '🎬 Video de fondo', 66, 30, 'show') +
        btn('ex', 'Exportar', 46, 52, 'pink', 'download') + bar('pb', 46, 68, 46, 'Renderizando 1080p…') + done('ok', 46, 80, 'Bajo_la_luna_lyric.mp4'),
      a:[['m',66,16],['c','s2'],['k','w1'],['w',600],['m',75,34],['c','b2'],['w',500],['m',52,56],['c','ex'],['s','pb'],['f','pb',1500],['s','ok'],['w',1600]] },
  ],
  social: [
    { t:'Escribe el guion, una escena por línea', html:
        card('c1', 5, 10, 56, 20, '<b>Escena 1</b><span class="tx" data-k="x1"></span>', 'show') + card('c2', 5, 36, 56, 20, '<b>Escena 2</b><span class="tx" data-k="x2"></span>', 'show') +
        card('c3', 5, 62, 56, 20, '<b>Escena 3</b><span class="tx" data-k="x3"></span>', 'show') + chip('hk', '🔥 Título gancho: 3 trucos rápidos', 66, 14),
      a:[['m',30,20],['c'],['t','x1','¿Sabías estos 3 trucos?'],['m',30,46],['c'],['t','x2','Uno: guarda con Ctrl+S'],['m',30,72],['c'],['t','x3','Síguenos para más'],['s','hk'],['w',1500]] },
    { t:'Elige una de las 45 voces gratis y escúchala', html:
        el('vl', 'mlist', P(5, 8, 50, 80), ['Dalia · México', 'Elvira · España', 'Jorge · México', 'Salomé · Colombia', 'Tomás · Argentina']
          .map((v, i) => `<div data-k="v${i}" class="m mli">${ic('mic')}${v}</div>`).join('')) +
        btn('pl', 'Escuchar', 62, 12, '', 'play') + wave('wv', 62, 30, 32, 26, 'anim') + done('ok', 62, 64, 'Voz generada · 0:14'),
      a:[['m',30,40],['w',300],['m',30,52],['c','v3'],['w',400],['m',70,16],['c','pl'],['s','wv'],['w',1200],['s','ok'],['w',1400]] },
    { t:'Pon imágenes o videos a cada escena y exporta', html:
        phone('ph', 6, 8, 30, 84, '<div class="words2"><b>3</b><b>TRUCOS</b><b>RÁPIDOS</b></div>', 'linear-gradient(160deg,#7c5cff,#14122b)') +
        drop('dz', 42, 8, 52, 30, 'Imagen o video para la escena') + file('f', 'oficina.jpg', 'image', 80, 74) + chip('sc', '✓ Escena 1 con imagen', 44, 44) +
        btn('ex', 'Exportar 9:16', 42, 58, 'pink', 'download') + bar('pb', 42, 74, 52, 'Creando video…') + done('ok', 42, 86, 'trucos_rapidos.mp4'),
      a:[['m',84,78],['c'],['d','f',58,18],['h','f'],['s','sc'],['w',500],['m',50,62],['c','ex'],['s','pb'],['f','pb',1400],['s','ok'],['w',1600]] },
  ],
  anim: [
    { t:'Sube 1 a 6 reels virales que te gusten (referencia)', html:
        drop('dz', 5, 10, 52, 44, 'Reels de referencia', 'Solo se copia el estilo') +
        file('r1', 'reel_viral_1.mp4', 'film', 74, 64) + file('r2', 'reel_viral_2.mp4', 'film', 74, 76) +
        chip('a1', '⚡ Ritmo rápido · 1.4 s por escena', 5, 62) + chip('a2', '🎨 Colores: <i class="sw" style="background:#ff3d6e"></i><i class="sw" style="background:#7c5cff"></i><i class="sw" style="background:#f7c948"></i>', 5, 74) +
        chip('a3', '🔤 Letra gruesa con contorno', 52, 88),
      a:[['m',78,68],['c'],['d','r1',18,26],['h','r1'],['m',78,80],['c'],['d','r2',30,30],['h','r2'],['w',300],['s','a1'],['w',300],['s','a2'],['w',300],['s','a3'],['w',1500]] },
    { t:'Escribe tu texto y genera la voz', html:
        el('ta', 'mta', P(5, 10, 52, 50), '<span class="tx"></span>') + btn('gv', 'Generar voz', 5, 68, 'pri', 'audio-lines') +
        wave('wv', 62, 14, 32, 24, 'anim') + done('ok', 62, 46, 'Voz lista · estilo copiado'),
      a:[['m',30,30],['c'],['t','ta','Deja de posponer.\nEmpieza hoy.\nTu yo del futuro te lo agradecerá.'],['m',14,72],['c','gv'],['s','wv'],['w',1100],['s','ok'],['w',1500]] },
    { t:'Mira la vista previa animada y exporta', html:
        phone('ph', 6, 8, 30, 84, '<div class="shape2"></div><div class="words2"><b>EMPIEZA</b><b>HOY</b></div>', 'radial-gradient(circle at 50% 40%,#2b2140,#0b0a12)') +
        btn('pv', 'Vista previa', 42, 14, '', 'play') + btn('ex', 'Exportar MP4', 42, 34, 'pink', 'download') +
        bar('pb', 42, 52, 52, 'HyperFrames renderizando…') + done('ok', 42, 66, 'empieza_hoy.mp4'),
      a:[['m',50,18],['c','pv'],['k','ph'],['w',1400],['m',50,38],['c','ex'],['s','pb'],['f','pb',1500],['s','ok'],['w',1500]] },
  ],
  reel: [
    { t:'Sube tu video cantando: la letra sale sola', html:
        drop('dz', 5, 8, 90, 40, 'Arrastra tu video aquí', 'Whisper escucha y escribe la letra') + file('f', 'cover_en_vivo.mp4', 'video', 74, 80) +
        film('fm', 5, 56, 90, 16) + el('tx', 'msubs hide', P(5, 76, 90, 9), '<i>Y lo siento</i><i>en el alma</i><i>cada noche</i>') +
        el('au', 'mwave hide', P(5, 87, 90, 8), Array.from({ length: 60 }, (_, i) => `<i style="height:${25 + Math.abs(Math.sin(i * .9) * 70)}%"></i>`).join('')),
      a:[['m',80,84],['c'],['d','f',40,24],['h','f'],['w',200],['s','fm'],['w',300],['s','tx'],['s','au'],['w',1600]] },
    { t:'Arrastra efectos y transiciones a la línea de tiempo', html:
        el('lib', 'mlib', P(60, 6, 36, 56), `<b>Efectos</b><div class="g"><i class="z">Zoom de golpe</i><i>Flash</i><i>Brillo</i><i>VHS</i></div>`) +
        film('fm', 4, 66, 92, 14) + el('fxt', 'mtrack', P(4, 82, 92, 8), '') +
        el('fx', 'mfx hide', P(70, 16), 'Zoom de golpe') + phone('ph', 8, 6, 22, 56, '<div class="pp"></div>', 'linear-gradient(170deg,#3d7be0,#16695f 50%,#06141a)'),
      a:[['s','fm'],['m',70,22],['w',400],['c'],['s','fx'],['d','fx',30,82],['w',300],['k','ph'],['w',600],['m',50,84],['w',1500]] },
    { t:'Elige el estilo de la letra y exporta en 9:16', html:
        phone('ph', 6, 6, 26, 86, '<div class="pp"></div><div class="words2 low" data-k="cap"><b>Y</b><b>LO</b><b>SIENTO</b></div>', 'linear-gradient(170deg,#3d7be0,#16695f 50%,#06141a)') +
        chip('c1', 'Viral amarillo', 40, 10, 'show big') + chip('c2', 'Neón', 64, 10, 'show big') + chip('c3', 'Karaoke', 40, 26, 'show big') + chip('c4', 'Impacto', 64, 26, 'show big') +
        btn('ex', 'Exportar', 40, 48, 'pink', 'download') + bar('pb', 40, 64, 54, 'Renderizando…') + done('ok', 40, 78, 'mi_reel.mp4 · listo para TikTok'),
      a:[['m',46,14],['c','c1'],['k','cap'],['w',600],['m',46,52],['c','ex'],['s','pb'],['f','pb',1400],['s','ok'],['w',1600]] },
  ],
  clipcut: [
    { t:'Pega el link de un video largo', html:
        inp('url', 5, 14, 62, 'https://…') + btn('go', 'Buscar clips virales', 70, 13, 'pink', 'wand-sparkles') +
        chip('m1', '▶ Podcast episodio 48 · 1:12:30', 5, 34) + chip('m2', '👁 1.2 M vistas', 5, 46) + bar('pb', 5, 62, 90, 'Descargando y analizando…'),
      a:[['m',30,18],['c'],['t','url','youtube.com/watch?v=podcast48'],['m',78,17],['c','go'],['s','m1'],['s','m2'],['s','pb'],['f','pb',1500],['w',1200]] },
    { t:'ClipCut mide audiencia, audio, frases y planos', html:
        el('cv', 'mcurve hide', P(5, 10, 90, 44), `<svg viewBox="0 0 100 40" preserveAspectRatio="none"><path d="M0 36 L6 32 L12 33 L18 20 L24 24 L30 28 L36 10 L42 14 L50 30 L58 26 L64 6 L70 15 L78 28 L86 24 L92 12 L100 22 L100 40 L0 40Z"/></svg>`) +
        el('k1', 'mpick hide', P(33, 8, 10, 48), '1') + el('k2', 'mpick hide', P(61, 8, 10, 48), '2') + el('k3', 'mpick hide', P(88, 8, 8, 48), '3') +
        chip('s1', '👁 Lo más repetido', 5, 64) + chip('s2', '🔊 Risas y aplausos', 30, 64) + chip('s3', '💬 Frases gancho', 56, 64) + chip('s4', '🎬 Cambios de plano', 5, 78),
      a:[['s','cv'],['w',500],['s','s1'],['w',250],['s','s2'],['w',250],['s','s3'],['w',250],['s','s4'],['w',300],['s','k1'],['w',300],['s','k2'],['w',300],['s','k3'],['w',1500]] },
    { t:'Descarga los clips o edítalos con subtítulos', html:
        [0, 1, 2].map(i => card('c' + i, 5 + i * 31, 8, 28, 80, `<div class="thumb"></div><b><span class="sc">${[96, 91, 87][i]}</span> Clip ${i + 1}</b><span>“${['Nadie te cuenta esto…', '¿En serio pasó eso?', 'El error que cometí'][i]}”</span><div class="row2"><i>${ic('download')}</i><i class="ed" data-k="e${i}">Editar</i></div>`)).join(''),
      a:[['s','c0'],['w',250],['s','c1'],['w',250],['s','c2'],['w',500],['m',27,80],['c','e0'],['w',1800]] },
  ],
};

/* ---------- reproductor ---------- */
const CUR = `<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 2l15 10-6.5 1.5L16 21l-3 1.3-3.4-7.3L4 19z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
class Tut {
  constructor(host, key){
    this.host = host; this.steps = T[key]; this.i = 0; this.run = 0; this.visible = false;
    host.innerHTML = `<div class="tw"><div class="tw-bar"><i></i><i></i><i></i><span>StudioX</span><b class="tw-step"></b></div>
      <div class="tw-body"><div class="tw-scene"></div><div class="tw-cur">${CUR}</div><div class="tw-ripple"></div></div></div>
      <ol class="tw-steps">${this.steps.map((s, i) => `<li data-i="${i}"><b>${i + 1}</b><span>${s.t}</span><em><u></u></em></li>`).join('')}</ol>`;
    this.scene = host.querySelector('.tw-scene'); this.cur = host.querySelector('.tw-cur'); this.rip = host.querySelector('.tw-ripple');
    host.querySelectorAll('.tw-steps li').forEach(li => li.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); this.go(+li.dataset.i); }));
    const set = v => { if (v && !this.visible){ this.visible = true; this.go(this.i); } else if (!v && this.visible){ this.visible = false; this.run++; } };
    new IntersectionObserver(es => set(es[0].isIntersecting), { threshold:.25 }).observe(host);
    // respaldo por si el navegador no avisa (pestaña en segundo plano)
    const check = () => { const r = host.getBoundingClientRect(); set(r.bottom > 80 && r.top < innerHeight - 80); };
    addEventListener('scroll', check, { passive:true }); setTimeout(check, 100);
  }
  q(k){ return this.scene.querySelector(`[data-k="${k}"]`); }
  pos(x, y){ this.cur.style.left = x + '%'; this.cur.style.top = y + '%'; this.cx = x; this.cy = y; }
  async go(i){
    const run = ++this.run, st = this.steps[i]; this.i = i;
    this.host.querySelector('.tw-step').textContent = `Paso ${i + 1} de ${this.steps.length}`;
    this.host.querySelectorAll('.tw-steps li').forEach((li, j) => { li.classList.toggle('on', j === i); li.classList.toggle('done', j < i);
      const u = li.querySelector('u'); u.style.transition = 'none'; u.style.width = j < i ? '100%' : '0'; });
    this.scene.innerHTML = st.html; this.scene.classList.remove('fade'); void this.scene.offsetWidth; this.scene.classList.add('fade');
    if (window.lucide) lucide.createIcons();
    this.cur.style.transition = 'none'; this.pos(92, 92); void this.cur.offsetWidth; this.cur.style.transition = '';
    const total = st.a.reduce((s, a) => s + ({ w:a[1], m:550, c:250, d:900, t:(a[2] || '').length * 45, f:a[2] || 1200 }[a[0]] || 0), 0);
    const u = this.host.querySelector(`.tw-steps li[data-i="${i}"] u`); void u.offsetWidth;
    u.style.transition = `width ${total}ms linear`; u.style.width = '100%';
    for (const a of st.a){
      if (run !== this.run) return;
      const [op, p1, p2, p3] = a;
      if (op === 'w') await sleep(p1);
      else if (op === 'm'){ this.pos(p1, p2); await sleep(550); }
      else if (op === 'c'){ this.rip.style.left = this.cx + '%'; this.rip.style.top = this.cy + '%'; this.rip.classList.remove('go'); void this.rip.offsetWidth; this.rip.classList.add('go');
        this.cur.classList.add('press'); if (p1){ const e = this.q(p1); e && e.classList.add('on'); } await sleep(250); this.cur.classList.remove('press'); }
      else if (op === 's'){ const e = this.q(p1); e && e.classList.remove('hide'); e && e.classList.add('show'); }
      else if (op === 'h'){ const e = this.q(p1); e && e.classList.add('gone'); }
      else if (op === 'k'){ const e = this.q(p1); e && e.classList.add('on'); }
      else if (op === 'd'){ const e = this.q(p1); if (e){ e.classList.remove('hide'); e.classList.add('show', 'drag'); e.style.left = p2 + '%'; e.style.top = p3 + '%'; } this.pos(p2 + 4, p3 + 4); await sleep(900); e && e.classList.remove('drag'); }
      else if (op === 't'){ const e = this.q(p1); const tx = e && (e.querySelector('.tx') || e); e && e.classList.add('typing');
        for (const ch of p2){ if (run !== this.run) return; tx.textContent += ch; await sleep(45); } e && e.classList.remove('typing'); }
      else if (op === 'f'){ const e = this.q(p1); const f = e && e.querySelector('.fill'); if (f){ f.style.transition = `width ${p2 || 1200}ms ease-in-out`; f.style.width = '100%'; } await sleep(p2 || 1200); }
    }
    if (run !== this.run) return;
    await sleep(300);
    if (run === this.run && this.visible) this.go((i + 1) % this.steps.length);
  }
}
document.querySelectorAll('[data-tut]').forEach(h => { if (T[h.dataset.tut]) new Tut(h, h.dataset.tut); });
})();
