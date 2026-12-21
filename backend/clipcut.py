"""ClipCut: descarga un video (link o archivo) y saca automáticamente sus momentos más virales.

Señales que usa (cada una es opcional; se combinan las que haya):
  • "Lo más repetido" de YouTube (heatmap público del video) → lo que más vio la audiencia.
  • Energía del audio (gritos, risas, aplausos, drops) frente a lo normal del video.
  • Lo que se dice (Whisper): ritmo de habla y frases gancho (preguntas, exclamaciones, cifras, palabras fuertes).
  • Cambios de plano / movimiento (FFmpeg).
"""
import json
import re
import shutil
from pathlib import Path

from . import media, stt
from .util import DESCARGAS, SUBIDAS, new_id, run, tool, web_path

OUT = DESCARGAS / "clipcut"
URL_RE = re.compile(r"^https?://[^\s/$.?#].[^\s]*$", re.I)
HOOK_WORDS = {
    "nunca", "siempre", "secreto", "increible", "increíble", "mira", "miren", "escucha", "ojo", "atencion", "atención", "verdad",
    "importante", "error", "errores", "dinero", "gratis", "truco", "trucos", "consejo", "jamas", "jamás", "nadie", "todos",
    "loco", "locura", "brutal", "wow", "jaja", "jajaja", "dios", "imposible", "historia", "problema", "mejor", "peor",
    "never", "secret", "crazy", "insane", "money", "free", "nobody", "everyone", "best", "worst", "amazing", "wait",
}


def _download(job, url):
    import yt_dlp
    d = OUT / "src"
    d.mkdir(parents=True, exist_ok=True)
    name = new_id(10)

    def hook(s):
        if s.get("status") == "downloading":
            tot = s.get("total_bytes") or s.get("total_bytes_estimate") or 0
            if tot:
                f = s.get("downloaded_bytes", 0) / tot
                job.update(.02 + .25 * f, f"Descargando video… {int(f * 100)}%")
    opts = {"format": "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]/b",
            "merge_output_format": "mp4", "outtmpl": str(d / f"{name}.%(ext)s"), "noplaylist": True,
            "quiet": True, "no_warnings": True, "noprogress": True, "progress_hooks": [hook],
            "ffmpeg_location": str(Path(tool("ffmpeg")).parent), "js_runtimes": {"deno": {}, "node": {}}}
    job.update(.02, "Leyendo el link…")
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=True)
    path = Path(info["requested_downloads"][0]["filepath"])
    meta = {"title": info.get("title") or "", "uploader": info.get("uploader") or info.get("channel") or "",
            "views": info.get("view_count"), "likes": info.get("like_count"), "comments": info.get("comment_count"),
            "site": info.get("extractor_key") or "", "heatmap": info.get("heatmap") or [],
            "chapters": [{"t": c.get("start_time", 0), "title": c.get("title", "")} for c in (info.get("chapters") or [])]}
    return path, meta


def _norm01(a):
    import numpy as np
    a = np.asarray(a, dtype=float)
    if not len(a):
        return a
    lo, hi = np.percentile(a, 5), np.percentile(a, 98)
    if hi - lo < 1e-9:
        return np.zeros_like(a)
    return np.clip((a - lo) / (hi - lo), 0, 1)


def _audio_energy(path, D):
    import numpy as np
    pcm = media.decode_pcm(path, 8000)
    n = int(D)
    if not len(pcm) or n < 1:
        return np.zeros(max(1, n))
    rms = np.array([float(np.sqrt(np.mean(pcm[i * 8000:(i + 1) * 8000] ** 2) + 1e-12)) for i in range(n)])
    db = 20 * np.log10(rms + 1e-6)
    # "emoción": sube respecto a lo que venía sonando (risas, gritos, drops)
    k = 15
    base = np.convolve(db, np.ones(k) / k, mode="same")
    excite = np.clip(db - base, 0, None)
    return .5 * _norm01(db) + .5 * _norm01(excite)


def _scenes(path, D, job):
    import numpy as np
    n = max(1, int(D))
    s = np.zeros(n)
    try:
        r = run([tool("ffmpeg"), "-hide_banner", "-i", str(path), "-an", "-vf",
                 "fps=4,scale=160:-2,select='gt(scene,0.32)',showinfo", "-f", "null", "-"], timeout=1800)
        for m in re.finditer(r"pts_time:([\d.]+)", r.stderr or ""):
            i = int(float(m.group(1)))
            if i < n:
                s[i] += 1
    except Exception:
        return s
    return _norm01(np.convolve(s, np.ones(5), mode="same"))


def _heat(meta, D):
    import numpy as np
    n = max(1, int(D))
    h = np.zeros(n)
    for b in meta.get("heatmap") or []:
        a, e, v = int(b.get("start_time", 0)), int(b.get("end_time", 0)) + 1, float(b.get("value", 0))
        h[max(0, a):min(n, e)] = np.maximum(h[max(0, a):min(n, e)], v)
    # el arranque siempre sale "muy visto" (todos empiezan ahí): no cuenta como momento viral
    k = min(n, max(5, int(n * .05)))
    h[:k] *= np.linspace(.15, 1, k)
    return _norm01(h) if h.any() else h


def _speech(tr, D):
    import numpy as np
    n = max(1, int(D))
    dens, hook = np.zeros(n), np.zeros(n)
    for seg in tr.get("segments", []):
        txt = seg["text"]
        bonus = (1.5 if "?" in txt or "¿" in txt else 0) + (1.5 if "!" in txt or "¡" in txt else 0) + (1 if re.search(r"\d", txt) else 0)
        for w in seg.get("words", []):
            i = int(w["t"])
            if i < n:
                dens[i] += 1
                if re.sub(r"[^\wáéíóúñ]", "", w["w"].lower()) in HOOK_WORDS:
                    hook[i] += 2
        a, e = int(seg["start"]), int(seg["end"]) + 1
        hook[a:min(n, e)] += bonus / max(1, e - a) * 3
    return _norm01(np.convolve(dens, np.ones(3) / 3, mode="same")), _norm01(np.convolve(hook, np.ones(5), mode="same"))


def _pick(score, D, n_clips, length, gap=3.0):
    """Ventanas de `length` s con mejor puntaje medio, sin encimarse."""
    import numpy as np
    L = max(5, int(length))
    if D <= L + 1:
        return [(0.0, D)]
    cs = np.concatenate([[0], np.cumsum(score)])
    win = (cs[L:] - cs[:-L]) / L
    used, out = np.zeros(len(win), bool), []
    for _ in range(n_clips):
        cand = np.where(~used, win, -1)
        i = int(cand.argmax())
        if cand[i] < 0:
            break
        out.append((float(i), float(min(D, i + L))))
        used[max(0, int(i - L - gap)):int(i + L + gap)] = True
    return sorted(out, key=lambda x: -win[int(x[0])])


def _snap(a, b, tr, D):
    """Ajusta inicio y fin a frases completas para que el clip no empiece ni termine a media palabra."""
    segs = tr.get("segments") or []
    if not segs:
        return a, b
    L = b - a
    starts = [s["start"] for s in segs if a - 4 <= s["start"] <= a + 2]
    if starts:
        a = min(starts, key=lambda x: abs(x - a))
    ends = [s["end"] for s in segs if a + L * .75 <= s["end"] <= a + L * 1.3]
    b = min(ends, key=lambda x: abs(x - (a + L))) + .25 if ends else a + L
    return max(0, a - .15), min(D, b)


def _reason(parts, i0, i1, tr, a, b):
    import numpy as np
    sl = slice(int(i0), max(int(i0) + 1, int(i1)))
    why = []
    if parts["heat"].any() and float(np.mean(parts["heat"][sl])) > .55:
        why.append(("eye", "De lo más repetido por la audiencia"))
    if float(np.mean(parts["audio"][sl])) > .6:
        why.append(("volume-2", "Pico de energía en el audio (risas, gritos o drop)"))
    if float(np.mean(parts["hook"][sl])) > .45:
        why.append(("message-circle", "Frases gancho: preguntas, exclamaciones o palabras fuertes"))
    if float(np.mean(parts["scene"][sl])) > .5:
        why.append(("clapperboard", "Mucho movimiento y cambios de plano"))
    if not why:
        why.append(("sparkles", "Buen balance de voz, ritmo e imagen"))
    text = " ".join(s["text"] for s in tr.get("segments", []) if s["end"] > a and s["start"] < b).strip()
    hook = ""
    if text:
        first = re.split(r"(?<=[.!?¡¿])\s+", text)[0]
        hook = first[:90] + ("…" if len(first) > 90 else "")
    return why, hook, text[:400]


def _cut(src, dst, a, b, frame, fmt):
    W, H = {"vertical": (1080, 1920), "cuadrado": (1080, 1080), "horizontal": (1920, 1080)}.get(fmt, (1080, 1920))
    if frame == "relleno":  # video completo al centro con fondo desenfocado
        vf = (f"split[a][b];[a]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},boxblur=28:2,eq=brightness=-.08[bg];"
              f"[b]scale={W}:{H}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=30")
        fl = ["-filter_complex", f"[0:v]{vf}[v]", "-map", "[v]", "-map", "0:a?"]
    else:  # recorta al centro, llena la pantalla
        fl = ["-vf", f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1,fps=30"]
    run([tool("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{a:.3f}", "-i", str(src), "-t", f"{b - a:.3f}",
         *fl, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k",
         "-movflags", "+faststart", str(dst)], timeout=1800)


def job_clipcut(job, url, upload, n_clips, length, fmt, frame, use_whisper, model, language):
    from .util import upload_path
    if url:
        if not URL_RE.match(url):
            raise ValueError("Pega un link completo que empiece por http:// o https://")
        src, meta = _download(job, url)
    else:
        src, meta = upload_path(upload), {"title": "Tu video", "heatmap": [], "chapters": []}
    info = media.probe(src)
    D = float(info["duration"])
    if D < 8:
        raise ValueError("El video es muy corto para sacar clips.")
    import numpy as np
    n = max(1, int(D))
    job.update(.3, "Midiendo la energía del audio…")
    audio = _audio_energy(src, D) if info["has_audio"] else np.zeros(n)
    job.update(.36, "Buscando cambios de plano…")
    scene = _scenes(src, D, job)
    heat = _heat(meta, D)
    tr = {"segments": []}
    if use_whisper and info["has_audio"]:
        tr = stt.transcribe(src, model=model, language=language or None, job=job, p0=.42, p1=.78)
    dens, hook = _speech(tr, D) if tr["segments"] else (np.zeros(n), np.zeros(n))
    parts = {"heat": heat[:n], "audio": audio[:n], "scene": scene[:n], "dens": dens[:n], "hook": hook[:n]}
    for k in parts:
        if len(parts[k]) < n:
            parts[k] = np.pad(parts[k], (0, n - len(parts[k])))
    has_heat, has_sp = bool(heat.any()), bool(tr["segments"])
    w = {"heat": .45 if has_heat else 0, "audio": .25, "scene": .1, "dens": .1 if has_sp else 0, "hook": .2 if has_sp else 0}
    tot = sum(w.values())
    score = sum(parts[k] * (w[k] / tot) for k in parts)
    # las primeras y últimas palabras de un video casi nunca son el mejor momento (intro/despedida)
    edge = min(n, 10)
    score[:edge] *= np.linspace(.6, 1, edge)
    score[-edge:] *= np.linspace(1, .7, edge)
    picks = _pick(score, D, n_clips, length)
    run_id = new_id(10)
    d = OUT / run_id
    d.mkdir(parents=True, exist_ok=True)
    clips = []
    top = float(max([score[int(a):max(int(a) + 1, int(b))].mean() for a, b in picks] + [1e-6]))
    for k, (a0, b0) in enumerate(picks):
        job.update(.8 + .19 * k / max(1, len(picks)), f"Cortando clip {k + 1} de {len(picks)}…")
        a, b = _snap(a0, b0, tr, D)
        f = d / f"clip_{k + 1:02d}.mp4"
        _cut(src, f, a, b, frame, fmt)
        th = d / f"clip_{k + 1:02d}.jpg"
        media.thumbnail(f, th, min(1.5, (b - a) / 3), width=320)
        why, hk, text = _reason(parts, a0, b0, tr, a, b)
        sc = float(score[int(a0):max(int(a0) + 1, int(b0))].mean())
        clips.append({"n": k + 1, "start": round(a, 2), "end": round(b, 2), "dur": round(b - a, 1),
                      "score": int(round(60 + 39 * sc / top)), "why": why, "hook": hk, "text": text,
                      "url": web_path(f), "thumb": web_path(th), "file": f.name})
    curve = [round(float(x), 3) for x in score]
    meta.pop("heatmap", None)
    res = {"run": run_id, "meta": meta, "duration": round(D, 2), "clips": clips, "curve": curve,
           "signals": {"heatmap": has_heat, "whisper": has_sp, "audio": bool(info["has_audio"]), "scenes": True}}
    (d / "clipcut.json").write_text(json.dumps(res, ensure_ascii=False), encoding="utf-8")
    return res


def to_upload(run_id, file):
    """Copia un clip a 'subidas' para abrirlo en el editor de Reel."""
    from .util import check_id
    if not re.match(r"^clip_\d{2}\.mp4$", str(file)):
        raise ValueError("Clip no válido.")
    src = OUT / check_id(run_id) / file
    if not src.exists():
        raise ValueError("Ese clip ya no existe. Vuelve a generarlo.")
    up = new_id(16)
    shutil.copyfile(src, SUBIDAS / f"{up}.mp4")
    return {"upload": up}
