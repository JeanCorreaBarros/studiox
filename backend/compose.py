"""Genera proyectos HyperFrames (HTML + GSAP) para Animación y Reel musical, y los renderiza a MP4."""
import html
import json
import math
import re
import shutil
import subprocess
import time
from pathlib import Path

from .media import LOOKS, normalize_video
from .util import MOTOR, NO_WINDOW, project_dir, tool, tool_env, web_path

FORMATS = {"youtube": (1920, 1080), "vertical": (1080, 1920), "square": (1080, 1080), "portrait": (1080, 1350)}
FONTS = {  # familia -> (peso, factor de tamaño)
    "Montserrat": (900, 1.0), "Poppins": (800, 1.0), "Oswald": (700, 1.1), "Archivo Black": (400, .95),
    "League Gothic": (400, 1.35), "Inter": (900, 1.0), "Playfair Display": (700, 1.0), "Outfit": (800, 1.0),
    "Nunito": (900, 1.0), "Roboto": (900, 1.0), "Lato": (900, 1.0), "Space Mono": (700, .9), "EB Garamond": (700, 1.05),
}
ASSET_RE = re.compile(r"^assets/[A-Za-z0-9_\-]+\.(mp4|jpg|png|wav|mp3|m4a)$")
STOP = set("para porque como pero este esta estos estas cuando donde desde hasta sobre entre todo toda todos todas "
           "tiene tienen hacer puede pueden quiero tengo sigue sigueme síguenos siguenos ahora también tambien "
           "solo mismo misma cada nunca siempre with that this have from your about".split())

PREVIEW_JS = r"""/* Vista previa de StudioX: solo se activa con ?preview (el render de HyperFrames la ignora). */
(function(){
  var q = new URLSearchParams(location.search); if (!q.has('preview')) return;
  var root = document.querySelector('[data-composition-id]');
  var W = +root.dataset.width, H = +root.dataset.height, D = +root.dataset.duration;
  document.documentElement.style.cssText = 'margin:0;height:100%;background:#000;overflow:hidden';
  document.body.style.cssText = 'margin:0;height:100%;overflow:hidden;background:#000';
  root.style.position = 'absolute'; root.style.left = '0'; root.style.top = '0'; root.style.transformOrigin = '0 0';
  function fit(){ var s = Math.min(innerWidth / W, innerHeight / H);
    root.style.transform = 'translate(' + (innerWidth - W * s) / 2 + 'px,' + (innerHeight - H * s) / 2 + 'px) scale(' + s + ')'; }
  addEventListener('resize', fit); fit();
  var fam = root.dataset.font; if (fam){ var l = document.createElement('link'); l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(fam) + ':wght@400;700;800;900&display=swap'; document.head.appendChild(l); }
  var look = root.dataset.lookCss; if (look) document.querySelectorAll('video').forEach(function(v){ v.style.filter = look; });
  var clips = [].slice.call(document.querySelectorAll('.clip')).map(function(el){
    var media = /VIDEO|AUDIO/.test(el.tagName);
    var c = { el: el, s: +el.dataset.start || 0, d: el.dataset.duration != null ? +el.dataset.duration : Infinity,
      ms: +(el.dataset.mediaStart || 0), media: media, vol: el.dataset.volume != null ? +el.dataset.volume : 1,
      fo: +(el.dataset.fadeOut || 0) };
    if (media){ el.preload = 'auto'; el.muted = !(el.tagName === 'AUDIO' || el.dataset.hasAudio === 'true'); }
    return c; });
  var tl = window.__timelines && window.__timelines[root.dataset.compositionId];
  var t = Math.min(D, +(q.get('t') || 0)), playing = false, base = 0, from = 0;
  function apply(){
    for (var i = 0; i < clips.length; i++){ var c = clips[i], on = t >= c.s && t < c.s + c.d;
      c.el.style.visibility = on ? '' : 'hidden';
      if (!c.media) continue;
      if (on){ var want = c.ms + (t - c.s), v = c.vol;
        if (c.fo && c.d !== Infinity) v *= Math.max(0, Math.min(1, (c.s + c.d - t) / c.fo));
        if (!c.el.muted) c.el.volume = Math.max(0, Math.min(1, v));
        if (playing){ if (c.el.paused){ try { c.el.currentTime = want; } catch(e){} var p = c.el.play(); if (p) p.catch(function(){}); }
          else if (Math.abs(c.el.currentTime - want) > .3) c.el.currentTime = want; }
        else { if (!c.el.paused) c.el.pause(); if (Math.abs(c.el.currentTime - want) > .04) c.el.currentTime = want; } }
      else if (!c.el.paused) c.el.pause(); }
    if (tl) tl.seek(t, false);
  }
  function post(type){ try { parent.postMessage({ hf: true, type: type, t: t, d: D, playing: playing }, '*'); } catch(e){} }
  function frame(now){ if (playing){ t = from + (now - base) / 1000; if (t >= D){ t = D; playing = false; post('ended'); } }
    apply(); post('time'); requestAnimationFrame(frame); }
  addEventListener('message', function(e){ var m = e.data || {}; if (!m.hf) return;
    if (m.cmd === 'play'){ if (t >= D - .05) t = 0; playing = true; from = t; base = performance.now(); }
    if (m.cmd === 'pause'){ playing = false; }
    if (m.cmd === 'seek'){ t = Math.max(0, Math.min(D, +m.t)); from = t; base = performance.now(); } });
  requestAnimationFrame(frame); post('ready');
})();
"""


def _e(s):
    return html.escape(str(s), quote=True)


def _num(v, lo, hi, default):
    try:
        return max(lo, min(hi, float(v)))
    except (TypeError, ValueError):
        return default


def _color(v, default):
    v = str(v or "")
    return v if re.match(r"^#[0-9a-fA-F]{6}$", v) else default


def _asset(v):
    v = str(v or "")
    if not ASSET_RE.match(v):
        raise ValueError("Ruta de archivo no válida: " + v)
    return v


def _setup(pid):
    d = project_dir(pid, create=True)
    gsap = MOTOR / "node_modules" / "gsap" / "dist" / "gsap.min.js"
    if not (d / "assets" / "gsap.min.js").exists():
        shutil.copy(gsap, d / "assets" / "gsap.min.js")
    (d / "assets" / "pv.js").write_text(PREVIEW_JS, encoding="utf-8")
    return d


def _fmt(cfg):
    fmt = cfg.get("format", "vertical")
    if fmt not in FORMATS:
        raise ValueError("Formato no válido.")
    return FORMATS[fmt]


def _outline(px, color="#000"):
    px = max(1, round(px))
    return ",".join(f"{x * px}px {y * px}px 0 {color}" for x, y in
                    ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1))) + f",0 {px * 2}px {px * 5}px rgba(0,0,0,.45)"


def _chunks(words, n, end):
    ch, cur = [], []
    for i, w in enumerate(words):
        cur.append(w)
        if len(cur) >= n or re.search(r"[.,!?;:…]$", w["w"]) or i == len(words) - 1:
            ch.append(cur)
            cur = []
    out = []
    for i, c in enumerate(ch):
        s = c[0]["t"]
        e = ch[i + 1][0]["t"] if i + 1 < len(ch) else end
        e = min(e, c[-1]["t"] + c[-1]["d"] + 1.2) if i + 1 < len(ch) else e
        out.append((s, max(s + .2, e), c))
    return out


def _page(W, H, D, font, body, css, js, look_css=""):
    return f"""<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>StudioX · composición</title>
<script src="assets/gsap.min.js"></script>
<style>
html,body{{margin:0;background:#000}}
#main{{position:relative;width:{W}px;height:{H}px;overflow:hidden;background:#000;font-family:'{font}',sans-serif}}
#main>.clip{{position:absolute;left:0;top:0;width:{W}px;height:{H}px;box-sizing:border-box}}
{css}
</style>
</head>
<body>
<div id="main" data-composition-id="main" data-start="0" data-duration="{D:.3f}" data-width="{W}" data-height="{H}" data-fps="30" data-font="{_e(font)}" data-look-css="{_e(look_css)}">
{body}
</div>
<script>
window.__timelines = window.__timelines || {{}};
const tl = gsap.timeline({{ paused: true }});
{js}
window.__timelines["main"] = tl;
</script>
<script src="assets/pv.js"></script>
</body>
</html>
"""


# ----------------------------------------------------------------------- SUBTÍTULOS
# Estilos (aspecto), animación de entrada, salida y resaltado de la palabra que se dice.
CAP_LOOKS = ("tiktok", "clasico", "caja", "karaoke", "impacto", "neon", "burbuja", "degradado", "sombra3d",
             "comic", "etiqueta", "minimal", "cine", "none")
CAP_ANIMS = ("pop", "rebote", "subir", "bajar", "fundido", "zoom", "desenfoque", "giro", "deslizar", "ola",
             "palabra", "maquina", "ninguna")
CAP_HIS = ("color", "caja", "escala", "subrayado", "brillo", "relleno", "ninguno")
CAP_OUTS = ("fundido", "zoom", "subir", "ninguna")
LOOK_DEFAULTS = {  # estilo -> (animación, resaltado)
    "tiktok": ("pop", "escala"), "clasico": ("subir", "ninguno"), "caja": ("pop", "caja"), "karaoke": ("subir", "relleno"),
    "impacto": ("zoom", "color"), "neon": ("fundido", "brillo"), "burbuja": ("pop", "color"), "degradado": ("rebote", "escala"),
    "sombra3d": ("pop", "escala"), "comic": ("giro", "escala"), "etiqueta": ("palabra", "caja"), "minimal": ("fundido", "subrayado"),
    "cine": ("desenfoque", "ninguno"),
}
CAP_ALIAS = {"box": ("caja", "pop", "caja"), "lineas": ("clasico", "subir", "ninguno")}


def cap_settings(st):
    """Normaliza las opciones de subtítulos (acepta los nombres viejos)."""
    look = st.get("capStyle", "tiktok")
    anim, hi = st.get("capAnim", "auto"), st.get("capHi", "auto")
    if look in CAP_ALIAS:
        look, a2, h2 = CAP_ALIAS[look]
        anim = a2 if anim in (None, "", "auto") else anim
        hi = h2 if hi in (None, "", "auto") else hi
    if look not in CAP_LOOKS:
        look = "tiktok"
    da, dh = LOOK_DEFAULTS.get(look, ("pop", "color"))
    anim = anim if anim in CAP_ANIMS else da
    hi = hi if hi in CAP_HIS else dh
    out = st.get("capOut") if st.get("capOut") in CAP_OUTS else "fundido"
    return look, anim, hi, out


def _keyword_idx(words):
    best, bi = 0, -1
    for i, w in enumerate(words):
        n = len(re.sub(r"\W", "", w["w"]))
        if n >= 4 and re.sub(r"\W", "", w["w"]).lower() not in STOP and n > best:
            best, bi = n, i
    return bi


def _captions(groups, st, W, H, k, z0, track=3):
    """Subtítulos animados. Recibe [(inicio, fin, palabras)] con tiempos finales del video."""
    look, anim, hi, out = cap_settings(st)
    if look == "none":
        return "", "", ""
    font = st["font"]
    weight, fk = FONTS.get(font, (900, 1))
    size = _num(st.get("capSize"), 30, 180, 86) * k * fk
    txt, hc, box, acc = st["text"], st["highlight"], st["box"], st["accent"]
    up = bool(st.get("upper", True))
    keep = bool(st.get("capKeep", False))
    kwd = bool(st.get("capKeyword", False))
    pos = st.get("capPos", "center")
    vert = H > W
    y = _num(st.get("capY"), 5, 95, {"lower": 72 if vert else 80, "upper": 30 if vert else 22}.get(pos, 50))
    # ---- aspecto (CSS)
    base_color, base_shadow, hi_color = txt, _outline(size * .055), hc
    extra_in, extra_ci, fsz = "", "", 1.0
    if look == "clasico":
        base_shadow = _outline(size * .035)
    elif look == "impacto":
        base_color, hi_color, fsz = hc, txt, 1.12
        extra_in = "letter-spacing:-.01em;"
    elif look == "neon":
        base_color = "#ffffff"
        base_shadow = f"0 0 .06em #fff,0 0 .18em {hc},0 0 .42em {hc},0 0 .9em {hc}"
    elif look == "burbuja":
        base_shadow = "none"
        extra_in = "background:rgba(0,0,0,.62);padding:.22em .55em .26em;border-radius:.55em;"
    elif look == "degradado":
        base_shadow = "none"
        extra_in = "filter:drop-shadow(0 .06em 0 rgba(0,0,0,.85)) drop-shadow(0 .1em .25em rgba(0,0,0,.5));"
        extra_ci = f"background-image:linear-gradient(180deg,{hc},{acc});-webkit-background-clip:text;background-clip:text;color:transparent;"
    elif look == "sombra3d":
        st3 = max(1, size * .012)
        base_shadow = ",".join(f"{i * st3:.1f}px {i * st3:.1f}px 0 {hc}" for i in range(1, 7)) + f",0 0 {size * .02:.0f}px rgba(0,0,0,.5)"
    elif look == "comic":
        base_color = "#ffe14d"
        base_shadow = f"{size * .05:.0f}px {size * .06:.0f}px 0 #000"
        extra_in = f"-webkit-text-stroke:{size * .055:.1f}px #000;paint-order:stroke fill;rotate:-2deg;"
    elif look == "etiqueta":
        base_shadow = "none"
        extra_ci = f"background:{box};padding:.04em .26em .08em;margin:.06em .02em;border-radius:.18em;box-shadow:0 .08em 0 rgba(0,0,0,.35);"
    elif look == "minimal":
        weight, fsz = 600, .78
        base_shadow = "0 .04em .2em rgba(0,0,0,.65)"
    elif look == "cine":
        weight, fsz = 600, .72
        base_shadow = "0 .03em .25em rgba(0,0,0,.8)"
        extra_in = "letter-spacing:.04em;font-style:italic;"
    css = (f".cappos{{position:absolute;left:0;right:0;top:{y:.1f}%;transform:translateY(-50%);display:flex;justify-content:center}}"
           f".capin{{max-width:{int(W * .86)}px;text-align:center;font-weight:{weight};font-size:{size * fsz:.0f}px;line-height:1.16;"
           f"color:{base_color};text-shadow:{base_shadow};{'text-transform:uppercase;' if up else ''}{extra_in}}}"
           f".cw{{display:inline-block;margin:0 .03em}}"
           f".ci{{display:inline-block;padding:0 .08em;border-radius:.16em;{extra_ci}}}"
           f".cw:nth-child(even) .ci{{{'rotate:2.5deg;' if look == 'etiqueta' else ''}}}"
           f".cw:nth-child(odd) .ci{{{'rotate:-2deg;' if look == 'etiqueta' else ''}}}"
           f".ci.kw{{font-size:1.24em;{'' if look == 'degradado' else f'color:{acc};'}}}")
    glow = f"0 0 .1em {hc},0 0 .3em {hc},0 0 .6em {hc}"
    body, js = [], []
    for n, (s, e, words) in enumerate(groups):
        cid = f"c{n}"
        kw = _keyword_idx(words) if kwd and len(words) >= 2 else -1
        spans = " ".join(f'<span id="{cid}w{j}" class="cw"><span id="{cid}i{j}" class="ci{" kw" if j == kw else ""}">{_e(w["w"])}</span></span>'
                         for j, w in enumerate(words))
        body.append(f'<div id="{cid}" class="clip cap" data-start="{s:.3f}" data-duration="{e - s:.3f}" data-track-index="{track}" '
                    f'style="z-index:{z0}"><div class="cappos"><div id="{cid}x" class="capin">{spans}</div></div></div>')
        C = f"#{cid}x"
        # ---- entrada
        if anim == "pop":
            js.append(f'tl.fromTo("{C}",{{scale:.6,opacity:0}},{{scale:1,opacity:1,duration:.3,ease:"back.out(2.5)"}},{s:.3f});')
        elif anim == "rebote":
            js.append(f'tl.fromTo("{C}",{{y:{-90 * k:.0f},opacity:0}},{{y:0,opacity:1,duration:.6,ease:"bounce.out"}},{s:.3f});')
        elif anim in ("subir", "bajar"):
            d0 = 55 * k * (1 if anim == "subir" else -1)
            js.append(f'tl.fromTo("{C}",{{y:{d0:.0f},opacity:0}},{{y:0,opacity:1,duration:.4,ease:"power3.out"}},{s:.3f});')
        elif anim == "fundido":
            js.append(f'tl.fromTo("{C}",{{opacity:0}},{{opacity:1,duration:.35,ease:"power1.out"}},{s:.3f});')
        elif anim == "zoom":
            js.append(f'tl.fromTo("{C}",{{scale:1.8,opacity:0}},{{scale:1,opacity:1,duration:.32,ease:"power3.out"}},{s:.3f});')
        elif anim == "desenfoque":
            js.append(f'tl.fromTo("{C}",{{opacity:0,filter:"blur(14px)"}},{{opacity:1,filter:"blur(0px)",duration:.45,ease:"power2.out"}},{s:.3f});')
        elif anim == "giro":
            js.append(f'tl.fromTo("{C}",{{rotation:-14,scale:.55,opacity:0}},{{rotation:0,scale:1,opacity:1,duration:.45,ease:"back.out(2)"}},{s:.3f});')
        elif anim == "deslizar":
            js.append(f'tl.fromTo("{C}",{{x:{-W * .28:.0f},opacity:0}},{{x:0,opacity:1,duration:.45,ease:"power4.out"}},{s:.3f});')
        elif anim == "ola":
            for j in range(len(words)):
                js.append(f'tl.fromTo("#{cid}w{j}",{{y:{45 * k:.0f},opacity:0}},{{y:0,opacity:1,duration:.38,ease:"back.out(2.2)"}},{s + j * .06:.3f});')
        elif anim in ("palabra", "maquina"):
            for j, w in enumerate(words):
                sel, wt = f"#{cid}w{j}", max(s, w["t"] - .04)
                js.append(f'tl.set("{sel}",{{opacity:0}},{s:.3f});')
                if anim == "palabra":
                    js.append(f'tl.fromTo("{sel}",{{scale:.3,opacity:0}},{{scale:1,opacity:1,duration:.22,ease:"back.out(3)",immediateRender:false}},{wt:.3f});')
                else:
                    js.append(f'tl.set("{sel}",{{opacity:1}},{wt:.3f});')
        # ---- salida
        if e - s > .6:
            if out == "fundido":
                js.append(f'tl.to("{C}",{{opacity:0,duration:.16,ease:"power1.in"}},{e - .16:.3f});')
            elif out == "zoom":
                js.append(f'tl.to("{C}",{{scale:1.25,opacity:0,duration:.2,ease:"power2.in"}},{e - .2:.3f});')
            elif out == "subir":
                js.append(f'tl.to("{C}",{{y:{-40 * k:.0f},opacity:0,duration:.22,ease:"power2.in"}},{e - .22:.3f});')
        # ---- resaltado de la palabra que se está diciendo
        for j, w in enumerate(words):
            sel = f"#{cid}i{j}"
            t0 = max(s, w["t"])
            t1 = max(t0 + .1, min(e - .02, w["t"] + max(w["d"], .12) + .05))
            bc = acc if j == kw and look != "degradado" else base_color
            if hi == "color":
                js.append(f'tl.set("{sel}",{{color:"{hi_color}"}},{t0:.3f});')
                if not keep:
                    js.append(f'tl.set("{sel}",{{color:"{bc}"}},{t1:.3f});')
            elif hi == "caja":
                on_bg, off_bg = (hc, box) if look == "etiqueta" else (box, "rgba(0,0,0,0)")
                js.append(f'tl.set("{sel}",{{backgroundColor:"{on_bg}"}},{t0:.3f});')
                if not keep:
                    js.append(f'tl.set("{sel}",{{backgroundColor:"{off_bg}"}},{t1:.3f});')
            elif hi == "escala":
                col = "" if look == "degradado" else f',color:"{hi_color}"'
                js.append(f'tl.to("{sel}",{{scale:1.18{col},duration:.1,ease:"back.out(3)"}},{t0:.3f});')
                back = "" if (look == "degradado" or keep) else f',color:"{bc}"'
                js.append(f'tl.to("{sel}",{{scale:1{back},duration:.1,ease:"power1.out"}},{t1:.3f});')
            elif hi == "subrayado":
                js.append(f'tl.set("{sel}",{{boxShadow:"inset 0 -.13em 0 {hc}"}},{t0:.3f});')
                if not keep:
                    js.append(f'tl.set("{sel}",{{boxShadow:"inset 0 0 0 rgba(0,0,0,0)"}},{t1:.3f});')
            elif hi == "brillo":
                js.append(f'tl.set("{sel}",{{textShadow:"{glow}",color:"#ffffff"}},{t0:.3f});')
                if not keep:
                    js.append(f'tl.set("{sel}",{{textShadow:"{base_shadow}",color:"{bc}"}},{t1:.3f});')
            elif hi == "relleno":
                js.append(f'tl.fromTo("{sel}",{{color:"{bc}"}},{{color:"{hi_color}",duration:{max(.08, min(.6, w["d"])):.3f},ease:"none",immediateRender:false}},{t0:.3f});')
    return "\n".join(body), "\n".join(js), css



def _overlays(st, W, H, D, k, z):
    """Título gancho, usuario y barra de progreso (clips que duran todo el video)."""
    body, js, css = [], [], []
    hook, handle = str(st.get("hook") or "").strip(), str(st.get("handle") or "").strip()
    if hook:
        hs = 54 * k
        css.append(f".hook{{display:flex;justify-content:center;align-items:flex-start;padding-top:{int(H * (.09 if H > W else .06))}px}}"
                   f".hookin{{max-width:{int(W * .8)}px;background:{st['hookBg']};color:#fff;font-weight:900;font-size:{hs:.0f}px;"
                   f"line-height:1.18;text-align:center;text-transform:uppercase;padding:{hs * .32:.0f}px {hs * .5:.0f}px;"
                   f"border-radius:{hs * .3:.0f}px;box-shadow:0 {hs * .2:.0f}px {hs * .6:.0f}px rgba(0,0,0,.35)}}")
        body.append(f'<div id="hook" class="clip hook" data-start="0" data-duration="{D:.3f}" data-track-index="4" style="z-index:{z}">'
                    f'<div id="hooki" class="hookin">{_e(hook)}</div></div>')
        js.append('tl.fromTo("#hooki",{scale:.4,opacity:0,rotation:-6},{scale:1,opacity:1,rotation:-1.5,duration:.55,ease:"back.out(2.2)"},0.05);')
    if handle:
        css.append(f".handle{{display:flex;justify-content:center;align-items:flex-end;padding-bottom:{int((150 if H > W else 60) * k)}px;"
                   f"color:#fff;font-weight:700;font-size:{34 * k:.0f}px;text-shadow:{_outline(2 * k)}}}")
        body.append(f'<div id="handle" class="clip handle" data-start="0" data-duration="{D:.3f}" data-track-index="5" '
                    f'style="z-index:{z}"><div id="handlei">{_e(handle)}</div></div>')
        js.append('tl.fromTo("#handlei",{opacity:0,y:20},{opacity:.92,y:0,duration:.6,ease:"power2.out"},0.4);')
    if st.get("progress", True):
        css.append(f"#barra{{position:absolute;left:0;bottom:0;width:{W}px;height:{max(6, int(10 * k))}px;background:{st['highlight']};transform-origin:0 50%}}")
        body.append(f'<div id="prog" class="clip" data-start="0" data-duration="{D:.3f}" data-track-index="6" style="z-index:{z}"><div id="barra"></div></div>')
        js.append(f'tl.fromTo("#barra",{{scaleX:0}},{{scaleX:1,duration:{D:.3f},ease:"none"}},0);')
    return "\n".join(body), "\n".join(js), "".join(css)


def _particles(W, H, D, k, color, z, count=22):
    import random
    rnd = random.Random(42)
    dots, js = [], []
    for i in range(count):
        r = (4 + rnd.random() * 12) * k
        x, y = rnd.random() * W, H * (.3 + rnd.random() * .8)
        dots.append(f'<i id="pt{i}" style="position:absolute;left:{x:.0f}px;top:{y:.0f}px;width:{r * 2:.0f}px;height:{r * 2:.0f}px;'
                    f'border-radius:50%;background:{color};opacity:{.12 + rnd.random() * .25:.2f}"></i>')
        js.append(f'tl.fromTo("#pt{i}",{{y:0,x:0}},{{y:{-H * (.4 + rnd.random() * .5):.0f},x:{(rnd.random() - .5) * 120 * k:.0f},duration:{D:.3f},ease:"none"}},0);')
    body = (f'<div id="particulas" class="clip" data-start="0" data-duration="{D:.3f}" data-track-index="2" '
            f'style="z-index:{z};pointer-events:none">{"".join(dots)}</div>')
    return body, "\n".join(js)


def _music(cfg, D):
    m = cfg.get("music")
    if not m:
        return ""
    src, vol, mdur = _asset(m["src"]), _num(m.get("volume"), 0, 1, .18), _num(m.get("duration"), 1, 36000, D)
    out, t, i = [], 0.0, 0
    while t < D - .05 and i < 50:
        dur = min(mdur, D - t)
        fade = ' data-fade-out="2"' if t + dur >= D - .05 else ""
        out.append(f'<audio id="musica{i}" class="clip" data-start="{t:.3f}" data-duration="{dur:.3f}" data-track-index="8" '
                   f'data-volume="{vol:.2f}"{fade} src="{src}"></audio>')
        t += mdur
        i += 1
    return "\n".join(out)


def _style(cfg):
    st = dict(cfg.get("style") or {})
    font = st.get("font") if st.get("font") in FONTS else "Montserrat"
    st.update({"font": font, "text": _color(st.get("text"), "#ffffff"), "highlight": _color(st.get("highlight"), "#ffe14d"),
               "box": _color(st.get("box"), "#ff3d6e"), "hookBg": _color(st.get("hookBg"), "#ff3d6e"),
               "bg": _color(st.get("bg"), "#0f172a"), "bg2": _color(st.get("bg2"), "#7c5cff"),
               "accent": _color(st.get("accent"), "#ff3d6e"), "accent2": _color(st.get("accent2"), "#7c5cff"),
               "hook": cfg.get("hook", ""), "handle": cfg.get("handle", "")})
    return st


# ======================================================================= ANIMACIÓN
def _keyword(words):
    cands = [(len(re.sub(r"\W", "", w["w"])), i, w) for i, w in enumerate(words)
             if len(re.sub(r"\W", "", w["w"])) >= 4 and re.sub(r"\W", "", w["w"]).lower() not in STOP]
    if not cands:
        return None
    return max(cands)[2]


LIST_RE = re.compile(r"^\s*(\d+[.)-]?|primero|segundo|tercero|cuarto|quinto|sexto|séptimo|octavo|noveno|décimo|uno|dos|tres)\b", re.I)
ORD = {"primero": 1, "segundo": 2, "tercero": 3, "cuarto": 4, "quinto": 5, "sexto": 6, "séptimo": 7, "octavo": 8,
       "noveno": 9, "décimo": 10, "uno": 1, "dos": 2, "tres": 3}


def build_anim(cfg):
    pid = cfg["project"]
    d = _setup(pid)
    W, H = _fmt(cfg)
    k = min(W, H) / 1080
    st = _style(cfg)
    D = _num(cfg.get("duration"), 1, 1800, 10)
    tr = _num(st.get("trans_dur"), .1, 1.5, .45)
    trans = st.get("transition", "slide")
    beat = _num(st.get("beat"), .5, 6, 2)
    energy = _num(st.get("energy"), .2, 1, .7)
    dim = _num(st.get("dim"), 0, .85, .35)
    visual = st.get("visual", "kinetic")
    weight, fk = FONTS[st["font"]]
    scenes = cfg.get("scenes") or []
    if not scenes:
        raise ValueError("No hay escenas.")
    body, js = [], []
    css = [f".in{{position:absolute;inset:0;overflow:hidden}}"
           f".bgl{{position:absolute;left:-15%;top:-15%;width:130%;height:130%}}"
           f".media{{position:absolute;left:0;top:0;width:{W}px;height:{H}px;object-fit:cover}}"
           f".shade{{position:absolute;inset:0;background:rgba(0,0,0,{dim:.2f})}}"
           f".blob{{position:absolute;border-radius:50%}}"
           f".stamp{{position:absolute;left:0;right:0;display:flex;justify-content:center}}"
           f".stampin{{background:{st['accent']};color:#fff;font-weight:{weight};font-size:{int(92 * k * fk)}px;line-height:1;"
           f"padding:{int(18 * k)}px {int(34 * k)}px;border-radius:{int(18 * k)}px;text-transform:uppercase;box-shadow:0 {int(14 * k)}px {int(40 * k)}px rgba(0,0,0,.35)}}"
           f".num{{position:absolute;left:0;right:0;text-align:center;font-weight:{weight};font-size:{int(330 * k * fk)}px;line-height:1;"
           f"color:{st['accent']};text-shadow:0 {int(10 * k)}px {int(40 * k)}px rgba(0,0,0,.4)}}"
           f".bar{{position:absolute;height:{int(26 * k)}px;border-radius:{int(13 * k)}px}}"]
    n = len(scenes)
    top_y = int(H * (.24 if H > W else .16))
    for i, sc in enumerate(scenes):
        s = _num(sc.get("start"), 0, D, 0)
        e = _num(sc.get("end"), s + .2, D, D)
        dur = min(D - s, (e - s) + (tr if i < n - 1 else 0))
        sid = f"s{i}"
        z = i + 1
        angle = (135 + i * 47) % 360
        c1, c2 = (st["bg"], st["bg2"]) if i % 2 == 0 else (st["bg2"], st["bg"])
        parts = [f'<div id="{sid}b" class="bgl" style="background:linear-gradient({angle}deg,{c1},{c2})"></div>']
        media = sc.get("media")
        if media:
            src = _asset(media["src"])
            if media.get("type") == "video":
                parts.append(f'<video id="{sid}m" class="clip media" data-start="{s:.3f}" data-duration="{dur:.3f}" '
                             f'data-media-start="0" data-track-index="1" muted playsinline src="{src}"></video>')
            else:
                parts.append(f'<img id="{sid}m" class="clip media" data-start="{s:.3f}" data-duration="{dur:.3f}" '
                             f'data-track-index="1" src="{src}" alt="">')
            parts.append(f'<div class="shade"></div>')
            zin, zout = (1.0, 1.14) if i % 2 == 0 else (1.14, 1.0)
            js.append(f'tl.fromTo("#{sid}m",{{scale:{zin}}},{{scale:{zout},duration:{dur:.3f},ease:"none"}},{s:.3f});')
        if visual != "minimal" and not media:
            # formas que se mueven al ritmo (beat) de la referencia
            for j in range(3):
                size = int((520 + j * 260) * k)
                col = [st["accent"], st["accent2"], st["highlight"]][j]
                x = int((W * (.15 + .55 * ((i + j) % 3) / 2)) - size / 2)
                y = int((H * (.2 + .5 * ((i * 2 + j) % 3) / 2)) - size / 2)
                parts.append(f'<div id="{sid}o{j}" class="blob" style="left:{x}px;top:{y}px;width:{size}px;height:{size}px;'
                             f'background:radial-gradient(circle,{col}88 0%,{col}00 68%)"></div>')
                js.append(f'tl.fromTo("#{sid}o{j}",{{x:0,y:0,scale:.8}},{{x:{(-1) ** j * 120 * k:.0f},y:{(-1) ** (i + j) * 90 * k:.0f},scale:1.15,duration:{dur:.3f},ease:"sine.inOut"}},{s:.3f});')
            beats = max(1, int((e - s) / beat))
            for b in range(min(beats, 40)):
                js.append(f'tl.fromTo("#{sid}b",{{scale:1}},{{scale:{1 + .05 * energy:.3f},rotation:{(-1) ** b * 2.5 * energy:.2f},duration:{beat * .5:.3f},ease:"power2.out",yoyo:true,repeat:1}},{s + b * beat:.3f});')
            if energy > .6:
                for j in range(2):
                    bw = int(W * (.38 + .2 * j))
                    yy = int(H * (.68 + .14 * j))
                    col = st["accent"] if j == 0 else st["accent2"]
                    parts.append(f'<div id="{sid}r{j}" class="bar" style="left:0;top:{yy}px;width:{bw}px;background:{col}"></div>')
                    js.append(f'tl.fromTo("#{sid}r{j}",{{x:{-bw if j == 0 else W}}},{{x:{int(W * .06) if j == 0 else W - bw - int(W * .06)},duration:.5,ease:"power4.out"}},{s + .1 + j * .08:.3f});')
        # número de lista o palabra clave grande
        words = sc.get("words") or []
        m = LIST_RE.match(str(sc.get("text", "")))
        if visual != "minimal" and m:
            tok = m.group(1).lower().rstrip(".)-")
            num = ORD.get(tok, tok if tok.isdigit() else None)
            if num:
                parts.append(f'<div id="{sid}n" class="num" style="top:{int(top_y - 90 * k)}px">{_e(num)}</div>')
                js.append(f'tl.fromTo("#{sid}n",{{scale:2.2,opacity:0,rotation:-12}},{{scale:1,opacity:1,rotation:0,duration:.5,ease:"back.out(1.8)"}},{s + .1:.3f});')
        elif visual == "kinetic":
            kw = _keyword(words)
            if kw:
                t0 = max(s + .05, min(e - .5, kw["t"] - .1))
                parts.append(f'<div class="stamp" style="top:{top_y}px"><div id="{sid}k" class="stampin">{_e(re.sub(r"[^\w¡!¿?áéíóúñÁÉÍÓÚÑü ]", "", kw["w"]))}</div></div>')
                js.append(f'tl.fromTo("#{sid}k",{{scale:0,rotation:-8,opacity:0}},{{scale:1,rotation:-3,opacity:1,duration:.45,ease:"back.out(2.4)"}},{t0:.3f});')
        body.append(f'<div id="{sid}" class="clip" data-start="{s:.3f}" data-duration="{dur:.3f}" data-track-index="1" '
                    f'style="z-index:{z}"><div id="{sid}i" class="in">{"".join(parts)}</div></div>')
        # transición de entrada
        if i == 0:
            js.append(f'tl.fromTo("#{sid}i",{{opacity:0}},{{opacity:1,duration:.35,ease:"power1.out"}},0);')
        elif trans == "fade":
            js.append(f'tl.fromTo("#{sid}i",{{opacity:0}},{{opacity:1,duration:{tr:.3f},ease:"power1.inOut"}},{s:.3f});')
        elif trans == "zoom":
            js.append(f'tl.fromTo("#{sid}i",{{opacity:0,scale:1.35}},{{opacity:1,scale:1,duration:{tr:.3f},ease:"power3.out"}},{s:.3f});')
        elif trans == "wipe":
            js.append(f'tl.fromTo("#{sid}i",{{clipPath:"inset(0% 100% 0% 0%)"}},{{clipPath:"inset(0% 0% 0% 0%)",duration:{tr:.3f},ease:"power3.inOut"}},{s:.3f});')
        elif trans == "none":
            pass
        else:
            js.append(f'tl.fromTo("#{sid}i",{{xPercent:100}},{{xPercent:0,duration:{tr:.3f},ease:"power3.inOut"}},{s:.3f});')

    if st.get("particles", True):
        pb, pj = _particles(W, H, D, k, st["highlight"], n + 1)
        body.append(pb)
        js.append(pj)
    # subtítulos por grupos de palabras
    chunk = int(_num(st.get("chunk"), 1, 8, 3))
    groups = []
    for sc in scenes:
        ws = sc.get("words") or []
        if ws:
            groups += _chunks(ws, chunk, _num(sc.get("end"), 0, D, D))
    cb, cj, ccss = _captions(groups, st, W, H, k, n + 2)
    ob, oj, ocss = _overlays(st, W, H, D, k, n + 3)
    body += [cb, ob]
    js += [cj, oj]
    css += [ccss, ocss]
    if cfg.get("voice"):
        body.append(f'<audio id="voz" class="clip" data-start="0" data-duration="{D:.3f}" data-track-index="7" '
                    f'data-volume="1" src="{_asset(cfg["voice"])}"></audio>')
    body.append(_music(cfg, D))
    page = _page(W, H, D, st["font"], "\n".join(body), "\n".join(css), "\n".join(js))
    (d / "index.html").write_text(page, encoding="utf-8")
    (d / "project.json").write_text(json.dumps({"kind": "anim", "config": cfg}, ensure_ascii=False), encoding="utf-8")
    return {"url": web_path(d / "index.html") + "?preview", "duration": D}


# ======================================================================= REEL MUSICAL
def _map_time(t, segs):
    for a, b, o in segs:
        if a - .02 <= t <= b + .02:
            return o + max(0, min(b, t) - a)
    return None


TRANSITIONS = ("flash", "zoom", "negro", "glitch", "barrido", "deslizar", "giro", "sacudida", "luz", "parpadeo",
               "color", "suave", "corte", "aleatorio")
MOTIONS = ("ninguno", "acercar", "alejar", "respirar", "lineas", "ritmo", "sacudida")
ZOOM_KINDS = ("golpe", "suave", "sacudida", "giro")


def _transition(trans, i, vid, os_, st, W, H, k, body, js):
    """Efecto en el corte que empieza en os_ (segundos del reel)."""
    if trans == "aleatorio":
        pool = ("flash", "zoom", "barrido", "giro", "luz", "glitch", "deslizar", "parpadeo")
        trans = pool[(i * 5 + 3) % len(pool)]
    V = f"#{vid}"
    if trans == "zoom":
        js.append(f'tl.fromTo("{V}",{{scale:1.22}},{{scale:1,duration:.4,ease:"power3.out"}},{os_:.3f});')
    elif trans == "suave":
        js.append(f'tl.fromTo("{V}",{{scale:1.08,opacity:.2}},{{scale:1,opacity:1,duration:.6,ease:"power2.out"}},{os_:.3f});')
    elif trans == "barrido":
        js.append(f'tl.fromTo("{V}",{{x:{W:.0f}}},{{x:0,duration:.32,ease:"power4.out"}},{os_:.3f});')
        body.append(f'<div id="fx{i}" class="clip" data-start="{os_:.3f}" data-duration=".4" data-track-index="2" style="z-index:5">'
                    f'<div id="fx{i}i" class="fx" style="background:linear-gradient(90deg,rgba(255,255,255,0),rgba(255,255,255,.55) 45%,rgba(255,255,255,0) 60%)"></div></div>')
        js.append(f'tl.fromTo("#fx{i}i",{{x:{W:.0f},opacity:1}},{{x:{-W:.0f},opacity:0,duration:.4,ease:"power3.out"}},{os_:.3f});')
    elif trans == "deslizar":
        js.append(f'tl.fromTo("{V}",{{y:{H:.0f}}},{{y:0,duration:.38,ease:"power4.out"}},{os_:.3f});')
    elif trans == "giro":
        js.append(f'tl.fromTo("{V}",{{rotation:-25,scale:1.6}},{{rotation:0,scale:1,duration:.45,ease:"power3.out"}},{os_:.3f});')
    elif trans == "sacudida":
        js.append(f'tl.fromTo("{V}",{{x:{-34 * k:.0f},scale:1.06}},{{x:0,scale:1,duration:.32,ease:"steps(6)"}},{os_:.3f});'
                  f'tl.fromTo("{V}",{{y:{20 * k:.0f}}},{{y:0,duration:.32,ease:"steps(5)"}},{os_:.3f});')
    elif trans in ("flash", "negro", "glitch", "color", "luz", "parpadeo"):
        col = {"flash": "#ffffff", "negro": "#000000", "glitch": st["accent"], "color": st["highlight"], "parpadeo": "#ffffff"}.get(trans)
        bg = (f"radial-gradient(circle at 70% 30%,rgba(255,190,90,.95),rgba(255,90,40,.55) 40%,rgba(255,60,0,0) 75%)"
              if trans == "luz" else col)
        fs = max(0, os_ - .12)
        dur = .9 if trans == "luz" else .5
        body.append(f'<div id="fx{i}" class="clip" data-start="{fs:.3f}" data-duration="{dur}" data-track-index="2" style="z-index:5">'
                    f'<div id="fx{i}i" class="fx" style="background:{bg}{";mix-blend-mode:screen" if trans == "luz" else ""}"></div></div>')
        if trans == "parpadeo":
            for n in range(3):
                js.append(f'tl.fromTo("#fx{i}i",{{opacity:.85}},{{opacity:0,duration:.07,immediateRender:{"true" if n == 0 else "false"}}},{fs + n * .12:.3f});')
        elif trans == "luz":
            js.append(f'tl.fromTo("#fx{i}i",{{opacity:0,scale:.8}},{{opacity:1,scale:1.15,duration:.25,ease:"power2.out"}},{fs:.3f});'
                      f'tl.to("#fx{i}i",{{opacity:0,duration:.55,ease:"power2.in"}},{fs + .3:.3f});')
        else:
            peak = .55 if trans == "glitch" else .92
            js.append(f'tl.fromTo("#fx{i}i",{{opacity:0}},{{opacity:{peak},duration:.12,ease:"power1.in"}},{fs:.3f});'
                      f'tl.to("#fx{i}i",{{opacity:0,duration:.32,ease:"power2.out"}},{fs + .14:.3f});')
        if trans == "glitch":
            js.append(f'tl.fromTo("{V}",{{x:{-40 * k:.0f}}},{{x:0,duration:.25,ease:"steps(4)"}},{os_:.3f});')


def _camera(cfg, st, segs, line_starts, beats, D, js):
    """Movimiento de cámara general (#cam) y zooms manuales (#cam2)."""
    motion = st.get("motion") if st.get("motion") in MOTIONS else "ninguno"
    amt = _num(st.get("motionAmt"), .02, .4, .12)
    if motion in ("acercar", "alejar"):
        a, b = (1, 1 + amt) if motion == "acercar" else (1 + amt, 1)
        for i, (sa, sb, so) in enumerate(segs):
            js.append(f'tl.fromTo("#cam",{{scale:{a}}},{{scale:{b},duration:{sb - sa:.3f},ease:"none",immediateRender:{"true" if i == 0 else "false"}}},{so:.3f});')
    elif motion == "respirar":
        t, n = 0.0, 0
        while t < D and n < 400:
            js.append(f'tl.to("#cam",{{scale:{1 + amt * .6:.3f},duration:1.6,ease:"sine.inOut"}},{t:.3f});'
                      f'tl.to("#cam",{{scale:1,duration:1.6,ease:"sine.inOut"}},{t + 1.6:.3f});')
            t += 3.2
            n += 1
    elif motion in ("lineas", "ritmo", "sacudida"):
        times = line_starts if motion == "lineas" else beats
        last = -9
        lvl = 0
        for t in sorted(times)[:600]:
            if t - last < (.45 if motion != "lineas" else .3) or t >= D:
                continue
            last = t
            if motion == "sacudida":
                js.append(f'tl.fromTo("#cam",{{x:{-14:.0f},y:{9:.0f}}},{{x:0,y:0,duration:.22,ease:"steps(4)",immediateRender:false}},{t:.3f});')
            elif motion == "ritmo":
                js.append(f'tl.fromTo("#cam",{{scale:{1 + amt:.3f}}},{{scale:1,duration:.35,ease:"power2.out",immediateRender:false}},{t:.3f});')
            else:  # corte de zoom en cada línea, alternando
                lvl = (lvl + 1) % 3
                js.append(f'tl.set("#cam",{{scale:{1 + amt * lvl * .75:.3f}}},{t:.3f});')
    # zooms puestos a mano en la línea de tiempo
    for z in (cfg.get("zooms") or [])[:200]:
        kind = z.get("kind") if z.get("kind") in ZOOM_KINDS else "golpe"
        t = _num(z.get("t"), 0, D, 0)
        dur = _num(z.get("d"), .2, 20, 1.2)
        sc = _num(z.get("scale"), 1.02, 2.5, 1.3)
        fx, fy = _num(z.get("x"), 0, 100, 50), _num(z.get("y"), 0, 100, 40)
        org = f'transformOrigin:"{fx:.0f}% {fy:.0f}%",'
        if kind == "golpe":
            js.append(f'tl.set("#cam2",{{{org}scale:{sc:.3f}}},{t:.3f});tl.set("#cam2",{{scale:1}},{min(D, t + dur):.3f});')
        elif kind == "suave":
            js.append(f'tl.to("#cam2",{{{org}scale:{sc:.3f},duration:.45,ease:"power2.inOut"}},{t:.3f});'
                      f'tl.to("#cam2",{{scale:1,duration:.45,ease:"power2.inOut"}},{max(t + .45, t + dur - .45):.3f});')
        elif kind == "sacudida":
            js.append(f'tl.fromTo("#cam2",{{{org}x:-18,y:10,rotation:-1.2}},{{x:0,y:0,rotation:0,duration:{min(dur, 1):.2f},ease:"steps(8)",immediateRender:false}},{t:.3f});')
        elif kind == "giro":
            js.append(f'tl.fromTo("#cam2",{{{org}rotation:-8,scale:{sc:.3f}}},{{rotation:0,scale:1,duration:{min(dur, 1.2):.2f},ease:"power3.out",immediateRender:false}},{t:.3f});')


def _screen_fx(st, W, H, D, k, beats, z, body, js, css):
    """Efectos de pantalla encima del video (no tocan el video, solo capas)."""
    if st.get("vignette"):
        body.append(f'<div id="vig" class="clip" data-start="0" data-duration="{D:.3f}" data-track-index="12" style="z-index:{z}">'
                    f'<div class="fx" style="background:radial-gradient(ellipse at center,rgba(0,0,0,0) 55%,rgba(0,0,0,.6) 100%)"></div></div>')
    if st.get("bars"):
        bh = int(H * (.1 if H > W else .11))
        body.append(f'<div id="bars" class="clip" data-start="0" data-duration="{D:.3f}" data-track-index="13" style="z-index:{z}">'
                    f'<div style="position:absolute;left:0;right:0;top:0;height:{bh}px;background:#000"></div>'
                    f'<div style="position:absolute;left:0;right:0;bottom:0;height:{bh}px;background:#000"></div></div>')
    if st.get("vhs"):
        body.append(f'<div id="vhs" class="clip" data-start="0" data-duration="{D:.3f}" data-track-index="14" style="z-index:{z}">'
                    f'<div class="fx" style="background:repeating-linear-gradient(0deg,rgba(0,0,0,.18) 0 {max(2, int(3 * k))}px,rgba(0,0,0,0) {max(2, int(3 * k))}px {max(4, int(6 * k))}px)"></div>'
                    f'<div class="fx" style="background:linear-gradient(90deg,rgba(255,0,80,.06),rgba(0,200,255,.06))"></div></div>')
    if st.get("warm"):
        body.append(f'<div id="warm" class="clip" data-start="0" data-duration="{D:.3f}" data-track-index="15" style="z-index:{z}">'
                    f'<div class="fx" style="background:linear-gradient(160deg,rgba(255,140,40,.22),rgba(80,20,0,0) 45%,rgba(120,30,0,.28));mix-blend-mode:soft-light"></div></div>')
    if st.get("beatFlash") and beats:
        body.append(f'<div id="bf" class="clip" data-start="0" data-duration="{D:.3f}" data-track-index="16" style="z-index:{z}">'
                    f'<div id="bfi" class="fx" style="background:#fff;opacity:0"></div></div>')
        last = -9
        for t in sorted(beats)[:600]:
            if t - last < .45 or t >= D:
                continue
            last = t
            js.append(f'tl.fromTo("#bfi",{{opacity:.28}},{{opacity:0,duration:.18,ease:"power2.out",immediateRender:false}},{t:.3f});')


# ----------------------------------------------------------------------- EFECTOS CON TIEMPO (estilo CapCut)
# Cada efecto es un clip en la línea de tiempo: {"type", "t", "d", "intensity" 0-100, "color", "x", "y"}.
# Los de cámara se aplican a una capa propia alrededor del video; los de luz/retro son capas encima.
CAM_FX = {"zoom_golpe", "zoom_suave", "zoom_diamante", "zoom_rebote", "zoom_entrada", "ken_burns", "alejar", "sacudida",
          "terremoto", "giro", "paneo", "respirar", "zoom_ritmo", "sacudida_ritmo", "explosion", "glitch"}
OVER_FX = {"flash", "flash_ritmo", "estrobo", "brillo_sonado", "brillo_intenso", "luz_calida", "destello", "rayo", "halo",
           "color", "bn", "sepia", "duotono", "vhs", "cine", "vineta", "grano", "fundido_negro", "fundido_entrada", "explosion", "glitch"}
NOISE = ("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'>"
         "<filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/></filter>"
         "<rect width='100%25' height='100%25' filter='url(%23n)' opacity='.9'/></svg>")


def _fx_cam(e, i, t, d, I, k, W, beats, js):
    w = f"#fw{i}"
    end = t + d
    s = 1 + .6 * I
    typ = e["type"]
    if typ == "zoom_golpe":
        js.append(f'tl.set("{w}",{{scale:{s:.3f}}},{t:.3f});tl.set("{w}",{{scale:1}},{end:.3f});')
    elif typ == "zoom_suave":
        r = min(.5, d / 3)
        js.append(f'tl.fromTo("{w}",{{scale:1}},{{scale:{s:.3f},duration:{r:.3f},ease:"power2.inOut",immediateRender:false}},{t:.3f});'
                  f'tl.to("{w}",{{scale:1,duration:{r:.3f},ease:"power2.inOut"}},{end - r:.3f});')
    elif typ == "zoom_diamante":
        h = d / 2
        js.append(f'tl.fromTo("{w}",{{scale:1,rotation:0}},{{scale:{s:.3f},rotation:{-12 * I:.2f},duration:{h:.3f},ease:"power2.inOut",immediateRender:false}},{t:.3f});'
                  f'tl.to("{w}",{{scale:1,rotation:0,duration:{h:.3f},ease:"power2.inOut"}},{t + h:.3f});')
    elif typ == "zoom_rebote":
        js.append(f'tl.fromTo("{w}",{{scale:{s:.3f}}},{{scale:1,duration:{d:.3f},ease:"elastic.out(1,0.35)",immediateRender:false}},{t:.3f});')
    elif typ == "zoom_entrada":
        js.append(f'tl.fromTo("{w}",{{scale:{1 + I:.3f}}},{{scale:1,duration:{d:.3f},ease:"power3.out",immediateRender:false}},{t:.3f});')
    elif typ == "ken_burns":
        js.append(f'tl.fromTo("{w}",{{scale:1}},{{scale:{1 + .3 * I:.3f},duration:{d:.3f},ease:"none",immediateRender:false}},{t:.3f});tl.set("{w}",{{scale:1}},{end:.3f});')
    elif typ == "alejar":
        js.append(f'tl.fromTo("{w}",{{scale:{1 + .3 * I:.3f}}},{{scale:1,duration:{d:.3f},ease:"none",immediateRender:false}},{t:.3f});')
    elif typ in ("sacudida", "terremoto"):
        a = (26 if typ == "sacudida" else 55) * I * k + 3
        rot = 0 if typ == "sacudida" else 2.2 * I
        n = max(1, int(d / .07))
        js.append(f'tl.fromTo("{w}",{{x:{-a:.1f},y:{a * .5:.1f},rotation:{-rot:.2f},scale:{1 + .05 * I:.3f}}},'
                  f'{{x:{a:.1f},y:{-a * .5:.1f},rotation:{rot:.2f},duration:.07,repeat:{n},yoyo:true,ease:"steps(2)",immediateRender:false}},{t:.3f});'
                  f'tl.set("{w}",{{x:0,y:0,rotation:0,scale:1}},{end:.3f});')
    elif typ == "giro":
        js.append(f'tl.fromTo("{w}",{{rotation:{-35 * I:.1f},scale:{1 + .5 * I:.3f}}},{{rotation:0,scale:1,duration:{min(d, 1.2):.3f},ease:"power3.out",immediateRender:false}},{t:.3f});')
    elif typ == "paneo":
        dx = W * .08 * I
        js.append(f'tl.fromTo("{w}",{{x:{-dx:.0f},scale:{1 + .2 * I + .05:.3f}}},{{x:{dx:.0f},scale:{1 + .2 * I + .05:.3f},duration:{d:.3f},ease:"none",immediateRender:false}},{t:.3f});'
                  f'tl.set("{w}",{{x:0,scale:1}},{end:.3f});')
    elif typ == "respirar":
        n = max(1, int(d / 1.4))
        js.append(f'tl.fromTo("{w}",{{scale:1}},{{scale:{1 + .12 * I:.3f},duration:{d / (n + 1):.3f},repeat:{n},yoyo:true,ease:"sine.inOut",immediateRender:false}},{t:.3f});'
                  f'tl.set("{w}",{{scale:1}},{end:.3f});')
    elif typ in ("zoom_ritmo", "sacudida_ritmo"):
        last = -9
        for b in beats:
            if t <= b < end and b - last >= .3:
                last = b
                if typ == "zoom_ritmo":
                    js.append(f'tl.fromTo("{w}",{{scale:{1 + .3 * I:.3f}}},{{scale:1,duration:.32,ease:"power2.out",immediateRender:false}},{b:.3f});')
                else:
                    a = 22 * I * k + 4
                    js.append(f'tl.fromTo("{w}",{{x:{-a:.1f},y:{a * .6:.1f}}},{{x:0,y:0,duration:.22,ease:"steps(4)",immediateRender:false}},{b:.3f});')
    elif typ == "explosion":
        js.append(f'tl.fromTo("{w}",{{scale:{1 + .6 * I:.3f},rotation:{4 * I:.2f}}},{{scale:1,rotation:0,duration:{min(d, .7):.3f},ease:"power3.out",immediateRender:false}},{t:.3f});'
                  f'tl.fromTo("{w}",{{x:{-30 * I * k:.1f}}},{{x:0,duration:.3,ease:"steps(6)",immediateRender:false}},{t:.3f});')
    elif typ == "glitch":
        n = max(1, int(d / .1))
        js.append(f'tl.fromTo("{w}",{{x:{-28 * I * k - 4:.1f}}},{{x:{18 * I * k + 3:.1f},duration:.1,repeat:{n},yoyo:true,ease:"steps(3)",immediateRender:false}},{t:.3f});'
                  f'tl.set("{w}",{{x:0}},{end:.3f});')


def _fx_over(e, i, t, d, I, k, W, H, beats, body, js):
    typ = e["type"]
    col = _color(e.get("color"), {"brillo_intenso": "#ff4fd8", "color": "#ff3d6e", "duotono": "#7c5cff", "glitch": "#00e5ff"}.get(typ, "#ffffff"))
    oid = f"ov{i}"
    end = t + d
    layers, blend = "", ""
    fx = lambda css, x="": f'<div id="{oid}{x}" class="fx" style="{css}"></div>'
    if typ in ("flash", "flash_ritmo", "estrobo", "explosion"):
        layers = fx(f"background:{col if typ != 'explosion' else '#fff'};opacity:0")
    elif typ == "brillo_sonado":
        layers = fx("background:radial-gradient(circle at 50% 42%,rgba(255,255,255,.75),rgba(255,235,250,.25) 45%,rgba(255,255,255,0) 75%);mix-blend-mode:screen;opacity:0")
    elif typ == "brillo_intenso":
        layers = fx(f"background:radial-gradient(circle at 50% 45%,{col},rgba(0,0,0,0) 70%);mix-blend-mode:screen;opacity:0")
    elif typ == "luz_calida":
        layers = fx("background:linear-gradient(160deg,rgba(255,150,40,.55),rgba(80,20,0,0) 50%,rgba(255,80,0,.35));mix-blend-mode:screen;opacity:0")
    elif typ == "destello":
        layers = fx(f"left:{-W}px;width:{W * 3}px;background:linear-gradient(110deg,rgba(255,200,120,0) 30%,rgba(255,210,140,.85) 45%,rgba(255,120,60,.5) 52%,rgba(255,200,120,0) 66%);mix-blend-mode:screen")
    elif typ == "rayo":
        layers = fx("background:radial-gradient(ellipse at 60% 20%,#fff,rgba(190,215,255,.85) 35%,rgba(120,160,255,.35) 70%);mix-blend-mode:screen;opacity:0")
    elif typ == "halo":
        layers = fx("background:radial-gradient(circle at 50% 45%,rgba(255,255,255,.45),rgba(255,255,255,0) 40%,rgba(0,0,0,.45) 100%);mix-blend-mode:soft-light;opacity:0")
    elif typ == "color":
        layers = fx(f"background:{col};mix-blend-mode:color;opacity:0")
    elif typ == "bn":
        layers = fx("background:#808080;mix-blend-mode:saturation;opacity:0")
    elif typ == "sepia":
        layers = fx("background:#808080;mix-blend-mode:saturation;opacity:0", "a") + fx("background:#a5722f;mix-blend-mode:color;opacity:0", "b")
    elif typ == "duotono":
        layers = fx(f"background:linear-gradient(160deg,{col},#ff7a3d);mix-blend-mode:color;opacity:0")
    elif typ == "vhs":
        p = max(2, int(3 * k))
        layers = (fx(f"background:repeating-linear-gradient(0deg,rgba(0,0,0,.28) 0 {p}px,rgba(0,0,0,0) {p}px {p * 2}px);opacity:0", "a")
                  + fx("background:linear-gradient(90deg,rgba(255,0,90,.14),rgba(0,210,255,.14));mix-blend-mode:screen;opacity:0", "b")
                  + fx(f"top:0;height:{int(H * .06)}px;background:rgba(255,255,255,.12)", "c"))
    elif typ == "cine":
        bh = int(H * (.11 if H > W else .12))
        layers = (f'<div id="{oid}a" style="position:absolute;left:0;right:0;top:0;height:{bh}px;background:#000"></div>'
                  f'<div id="{oid}b" style="position:absolute;left:0;right:0;bottom:0;height:{bh}px;background:#000"></div>')
    elif typ == "vineta":
        layers = fx("background:radial-gradient(ellipse at center,rgba(0,0,0,0) 45%,rgba(0,0,0,.85) 100%);opacity:0")
    elif typ == "grano":
        layers = fx(f'background-image:url("{NOISE}");background-size:{int(220 * k)}px;mix-blend-mode:overlay;opacity:0')
    elif typ in ("fundido_negro", "fundido_entrada"):
        layers = fx("background:#000;opacity:0")
    elif typ == "glitch":
        layers = (fx(f"background:repeating-linear-gradient(0deg,{col} 0 {int(6 * k) + 2}px,rgba(0,0,0,0) {int(6 * k) + 2}px {int(40 * k) + 6}px);mix-blend-mode:screen;opacity:0", "a")
                  + fx("background:rgba(255,0,80,.25);mix-blend-mode:screen;opacity:0", "b"))
    else:
        return
    body.append(f'<div id="{oid}w" class="clip" data-start="{t:.3f}" data-duration="{d:.3f}" data-track-index="{30 + i}" '
                f'style="z-index:8;pointer-events:none;overflow:hidden">{layers}</div>')
    O = f"#{oid}"
    fade = min(.35, d / 4)

    def hold(sel, op):  # aparece, se mantiene y se va
        js.append(f'tl.fromTo("{sel}",{{opacity:0}},{{opacity:{op:.3f},duration:{fade:.3f},ease:"power1.out",immediateRender:false}},{t:.3f});'
                  f'tl.to("{sel}",{{opacity:0,duration:{fade:.3f},ease:"power1.in"}},{end - fade:.3f});')
    if typ in ("flash", "explosion"):
        js.append(f'tl.fromTo("{O}",{{opacity:{.5 + .5 * I:.2f}}},{{opacity:0,duration:{min(d, .6):.3f},ease:"power2.out",immediateRender:false}},{t:.3f});')
    elif typ == "flash_ritmo":
        last = -9
        for b in beats:
            if t <= b < end and b - last >= .3:
                last = b
                js.append(f'tl.fromTo("{O}",{{opacity:{.15 + .4 * I:.2f}}},{{opacity:0,duration:.2,ease:"power2.out",immediateRender:false}},{b:.3f});')
    elif typ == "estrobo":
        n = max(1, int(d / .14))
        js.append(f'tl.fromTo("{O}",{{opacity:{.4 + .5 * I:.2f}}},{{opacity:0,duration:.07,repeat:{n},repeatDelay:.07,ease:"none",immediateRender:false}},{t:.3f});')
    elif typ in ("brillo_sonado", "halo", "luz_calida", "color", "bn", "duotono", "vineta", "grano"):
        op = {"brillo_sonado": .9, "halo": 1, "luz_calida": .8, "color": .6, "bn": 1, "duotono": .7, "vineta": 1, "grano": .45}[typ] * (.35 + .65 * I)
        hold(O, op)
        if typ == "brillo_sonado" and d > 1.2:
            n = max(1, int(d / 1.2))
            js.append(f'tl.to("{O}",{{scale:1.12,duration:{d / (n + 1):.3f},repeat:{n},yoyo:true,ease:"sine.inOut"}},{t:.3f});')
        if typ == "grano":
            n = max(1, int(d / .08))
            js.append(f'tl.fromTo("{O}",{{backgroundPosition:"0px 0px"}},{{backgroundPosition:"{int(97 * k)}px {int(61 * k)}px",duration:.08,repeat:{n},ease:"steps(1)",immediateRender:false}},{t:.3f});')
    elif typ == "brillo_intenso":
        n = max(1, int(d / .3))
        js.append(f'tl.fromTo("{O}",{{opacity:{.25 + .2 * I:.2f},scale:.9}},{{opacity:{.55 + .45 * I:.2f},scale:1.15,duration:.15,repeat:{n},yoyo:true,ease:"sine.inOut",immediateRender:false}},{t:.3f});'
                  f'tl.set("{O}",{{opacity:0}},{end - .01:.3f});')
    elif typ == "sepia":
        hold(O + "a", .9 * (.4 + .6 * I))
        hold(O + "b", .55 * (.4 + .6 * I))
    elif typ == "destello":
        js.append(f'tl.fromTo("{O}",{{x:{-W * 1.2:.0f},opacity:{.5 + .5 * I:.2f}}},{{x:{W * 1.2:.0f},opacity:{.5 + .5 * I:.2f},duration:{d:.3f},ease:"power1.inOut",immediateRender:false}},{t:.3f});')
    elif typ == "rayo":
        for f in (0, .07, .2, .45, .52):
            if f * d < d:
                js.append(f'tl.fromTo("{O}",{{opacity:{.6 + .4 * I:.2f}}},{{opacity:0,duration:.08,ease:"power1.out",immediateRender:false}},{t + f * min(d, 1.5):.3f});')
    elif typ == "vhs":
        hold(O + "a", .5 + .5 * I)
        hold(O + "b", 1)
        n = max(1, int(d / 1.6))
        js.append(f'tl.fromTo("{O}c",{{y:{-H * .1:.0f}}},{{y:{H * 1.05:.0f},duration:{d / n:.3f},repeat:{n - 1},ease:"none",immediateRender:false}},{t:.3f});')
    elif typ == "cine":
        r = min(.6, d / 4)
        for sel, frm in ((O + "a", "-100%"), (O + "b", "100%")):
            js.append(f'tl.fromTo("{sel}",{{yPercent:{frm[:-1]}}},{{yPercent:0,duration:{r:.3f},ease:"power3.out",immediateRender:false}},{t:.3f});'
                      f'tl.to("{sel}",{{yPercent:{frm[:-1]},duration:{r:.3f},ease:"power3.in"}},{end - r:.3f});')
    elif typ == "fundido_negro":
        js.append(f'tl.fromTo("{O}",{{opacity:0}},{{opacity:1,duration:{d:.3f},ease:"power1.in",immediateRender:false}},{t:.3f});')
    elif typ == "fundido_entrada":
        js.append(f'tl.fromTo("{O}",{{opacity:1}},{{opacity:0,duration:{d:.3f},ease:"power1.out",immediateRender:false}},{t:.3f});')
    elif typ == "glitch":
        n = max(1, int(d / .12))
        js.append(f'tl.fromTo("{O}a",{{opacity:{.5 * I + .2:.2f},y:0}},{{opacity:0,y:{30 * k:.0f},duration:.12,repeat:{n},ease:"steps(2)",immediateRender:false}},{t:.3f});'
                  f'tl.fromTo("{O}b",{{opacity:{.6 * I:.2f}}},{{opacity:0,duration:.1,repeat:{n},repeatDelay:.02,ease:"steps(2)",immediateRender:false}},{t:.3f});')


def _effects(cfg, W, H, k, D, beats, body, js):
    """Devuelve (abrir, cerrar) de las capas de cámara que envuelven al video."""
    opens, closes = [], []
    for i, e in enumerate((cfg.get("effects") or [])[:120]):
        typ = str(e.get("type", ""))
        if typ not in CAM_FX and typ not in OVER_FX:
            continue
        t = _num(e.get("t"), 0, D, 0)
        d = _num(e.get("d"), .1, max(.1, D - t), 1)
        I = _num(e.get("intensity"), 0, 100, 50) / 100
        if typ in CAM_FX:
            fx_, fy = _num(e.get("x"), 0, 100, 50), _num(e.get("y"), 0, 100, 45)
            opens.append(f'<div id="fw{i}" style="position:absolute;left:0;top:0;width:{W}px;height:{H}px;transform-origin:{fx_:.0f}% {fy:.0f}%">')
            closes.append("</div>")
            _fx_cam(e, i, t, d, I, k, W, beats, js)
        if typ in OVER_FX:
            _fx_over(e, i, t, d, I, k, W, H, beats, body, js)
    return "".join(opens), "".join(closes)


def build_reel(cfg, for_render=False):
    pid = cfg["project"]
    d = _setup(pid)
    W, H = _fmt(cfg)
    k = min(W, H) / 1080
    st = _style(cfg)
    src = _asset(cfg.get("source", ""))
    look = cfg.get("look", "none") if cfg.get("look") in LOOKS else "none"
    if look != "none" and for_render:
        src = f"assets/video_look_{look}.mp4"
    trans_all = st.get("transition", "flash")
    segs_in = cfg.get("segments") or []
    if not segs_in:
        raise ValueError("No hay partes del video seleccionadas.")
    segs, o, trans_list = [], 0.0, []
    for sg in segs_in:
        a, b = float(sg["in"]), float(sg["out"])
        if b - a >= .1:
            segs.append((a, b, o))
            tr = sg.get("trans") or trans_all
            trans_list.append(tr if tr in TRANSITIONS else "flash")
            o += b - a
    D = o
    body, js = [], []
    css = [".vid{position:absolute;left:0;top:0;width:%dpx;height:%dpx;object-fit:cover}"
           ".fx{position:absolute;inset:0}"
           "#cam,#cam2{position:absolute;left:0;top:0;width:%dpx;height:%dpx;transform-origin:50%% 45%%}" % (W, H, W, H)]
    vids = []
    for i, (a, b, os_) in enumerate(segs):
        vid = f"v{i}"
        vids.append(f'<video id="{vid}" class="clip vid" data-start="{os_:.3f}" data-duration="{b - a:.3f}" '
                    f'data-media-start="{a:.3f}" data-track-index="0" data-has-audio="true" playsinline src="{src}"></video>')
        if i and trans_list[i] != "corte":
            _transition(trans_list[i], i, vid, os_, st, W, H, k, body, js)
    vids_html = "".join(vids)
    # subtítulos / letra: tiempos del video original → tiempos del reel
    groups, line_starts = [], []
    look_c, *_ = cap_settings(st)
    mode = st.get("capMode") or ("grupos" if look_c in ("tiktok", "caja", "etiqueta", "impacto", "comic") else "linea")
    for ln in cfg.get("lines") or []:
        words = []
        for w in ln.get("words") or []:
            mt = _map_time(float(w["t"]), segs)
            if mt is not None:
                words.append({"w": str(w["w"]), "t": mt, "d": float(w.get("d", .3))})
        if not words:
            mt = _map_time(float(ln.get("t", 0)), segs)
            if mt is None or not str(ln.get("text", "")).strip():
                continue
            toks = str(ln["text"]).split()
            span = max(.6, float(ln.get("end", ln["t"] + 2)) - float(ln["t"]))
            words = [{"w": tk, "t": mt + span * j / len(toks), "d": span / len(toks)} for j, tk in enumerate(toks)]
        line_starts.append(words[0]["t"])
        end = min(D, words[-1]["t"] + words[-1]["d"] + .35)
        if mode == "grupos":
            groups += _chunks(words, int(_num(st.get("chunk"), 1, 8, 3)), end)
        else:
            groups.append((words[0]["t"] - .05, end, words))
    groups = [(max(0, s), min(D, e), w) for s, e, w in groups if e > s]
    for j in range(len(groups) - 1):  # que dos subtítulos no se encimen
        s, e, w = groups[j]
        if e > groups[j + 1][0]:
            groups[j] = (s, max(s + .15, groups[j + 1][0]), w)
    beats = []
    for t in cfg.get("beats") or []:
        mt = _map_time(float(t), segs)
        if mt is not None:
            beats.append(mt)
    _camera(cfg, st, segs, line_starts, beats, D, js)
    fx_open, fx_close = _effects(cfg, W, H, k, D, beats, body, js)
    body.insert(0, '<div id="cam" style="z-index:1"><div id="cam2">' + fx_open + vids_html + fx_close + "</div></div>")
    _screen_fx(st, W, H, D, k, beats, 8, body, js, css)
    cb, cj, ccss = _captions(groups, st, W, H, k, 10)
    ob, oj, ocss = _overlays(st, W, H, D, k, 11)
    body += [cb, ob, _music(cfg, D)]
    js += [cj, oj]
    css += [ccss, ocss]
    page = _page(W, H, D, st["font"], "\n".join(body), "\n".join(css), "\n".join(js),
                 look_css="" if for_render else LOOKS[look][1])
    name = "index.html" if for_render else "preview.html"
    (d / name).write_text(page, encoding="utf-8")
    if not for_render:
        (d / "project.json").write_text(json.dumps({"kind": "reel", "config": cfg}, ensure_ascii=False), encoding="utf-8")
    return {"url": web_path(d / name) + "?preview", "duration": D, "look": look}


# ======================================================================= RENDER
QUALITY = {"rapida": "draft", "alta": "looks", "maxima": "delivery"}


def render(job, pid, quality="alta"):
    d = project_dir(pid)
    meta = json.loads((d / "project.json").read_text(encoding="utf-8"))
    cfg = meta["config"]
    if meta["kind"] == "reel":
        look = cfg.get("look", "none")
        if look in LOOKS and look != "none":
            baked = d / "assets" / f"video_look_{look}.mp4"
            if not baked.exists():
                W, H = _fmt(cfg)
                normalize_video(d / cfg["source"], baked, W, H, job=job, p0=0, p1=.3, look=look)
        build_reel(cfg, for_render=True)
        p0 = .3 if look != "none" else 0
    else:
        p0 = 0
    out_dir = d / "renders"
    out_dir.mkdir(exist_ok=True)
    out = out_dir / f"video_{time.strftime('%Y%m%d_%H%M%S')}.mp4"
    cmd = [tool("node"), tool("hyperframes"), "render", str(d), "-o", str(out),
           "--quality", QUALITY.get(quality, "looks"), "--workers", "1"]
    job.update(p0, "Renderizando con HyperFrames…")
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=tool_env(),
                            cwd=str(MOTOR), creationflags=NO_WINDOW, encoding="utf-8", errors="replace")
    tail = []
    for line in proc.stdout:
        line = line.strip()
        if line.startswith("@hf-progress"):
            try:
                pr = json.loads(line.split(" ", 1)[1])
                pct = float(pr.get("pct", 0)) / 100
                label = {"capture": "Capturando cuadros", "encode": "Codificando", "assemble": "Uniendo audio y video"}.get(pr.get("code"), "Preparando")
                extra = f" {pr['done']}/{pr['total']}" if pr.get("total") else ""
                job.update(p0 + (1 - p0) * pct, f"{label}{extra}")
            except (ValueError, KeyError):
                pass
        elif line:
            tail.append(line)
            tail = tail[-25:]
    if proc.wait() != 0 or not out.exists():
        raise RuntimeError("El render falló:\n" + "\n".join(tail[-12:]))
    return {"file": web_path(out), "name": out.name, "size": out.stat().st_size}
