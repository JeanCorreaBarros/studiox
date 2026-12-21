"""FFmpeg: información de archivos, cortes, normalización, looks de color y análisis de videos de referencia."""
import colorsys
import json
import math
import re
import subprocess
from pathlib import Path

from .util import NO_WINDOW, run, tool, tool_env

# Looks de color: filtro FFmpeg para el render + aproximación CSS para la vista previa
LOOKS = {
    "none":    ("", ""),
    "vivo":    ("eq=saturation=1.35:contrast=1.06", "saturate(1.35) contrast(1.06)"),
    "calido":  ("colorbalance=rs=.08:gs=.02:bs=-.08:rm=.05:bm=-.05,eq=saturation=1.1", "sepia(.22) saturate(1.15)"),
    "frio":    ("colorbalance=rs=-.06:bs=.08:bm=.05,eq=saturation=1.05", "hue-rotate(-12deg) saturate(1.05)"),
    "cine":    ("eq=contrast=1.12:saturation=.88:brightness=-.02,colorbalance=bs=.05:rh=.04", "contrast(1.12) saturate(.88) brightness(.97)"),
    "bn":      ("hue=s=0,eq=contrast=1.12", "grayscale(1) contrast(1.12)"),
    "vintage": ("curves=preset=vintage,eq=saturation=.9", "sepia(.45) contrast(.95) saturate(.9)"),
}


def probe(path):
    r = run([tool("ffprobe"), "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)])
    d = json.loads(r.stdout)
    v = next((s for s in d.get("streams", []) if s.get("codec_type") == "video"), None)
    a = next((s for s in d.get("streams", []) if s.get("codec_type") == "audio"), None)
    w, h = (int(v.get("width", 0)), int(v.get("height", 0))) if v else (0, 0)
    rot = 0
    if v:
        for sd in v.get("side_data_list", []) or []:
            if "rotation" in sd:
                rot = int(sd["rotation"])
        rot = int((v.get("tags") or {}).get("rotate", rot) or rot)
    if abs(rot) in (90, 270):
        w, h = h, w
    return {"duration": float(d.get("format", {}).get("duration") or 0), "width": w, "height": h,
            "has_video": bool(v) and v.get("codec_name") not in ("mjpeg", "png"), "has_audio": bool(a)}


def _run_progress(cmd, duration, job, p0, p1, label):
    """Ejecuta FFmpeg informando el avance (usa -progress)."""
    cmd = cmd[:1] + ["-progress", "pipe:1", "-nostats"] + cmd[1:]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=tool_env(),
                            creationflags=NO_WINDOW, encoding="utf-8", errors="replace")
    for line in proc.stdout:
        if line.startswith("out_time_ms=") and duration > 0 and job:
            try:
                t = int(line.split("=")[1]) / 1e6
                job.update(p0 + (p1 - p0) * min(1, t / duration), f"{label} {int(min(1, t / duration) * 100)}%")
            except ValueError:
                pass
    err = proc.stderr.read()
    if proc.wait() != 0:
        raise RuntimeError("FFmpeg falló: " + err[-500:])


def normalize_video(src, dst, w, h, job=None, p0=0, p1=1, start=None, end=None, look="none", audio=True):
    """Corta (start/end), encuadra a w×h (cover), 30 fps, H.264 + AAC. Apto para Chrome y HyperFrames."""
    info = probe(src)
    vf = f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},setsar=1,fps=30"
    if LOOKS.get(look, ("",))[0]:
        vf += "," + LOOKS[look][0]
    cmd = [tool("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error"]
    if start:
        cmd += ["-ss", f"{float(start):.3f}"]
    cmd += ["-i", str(src)]
    if end:
        cmd += ["-t", f"{float(end) - float(start or 0):.3f}"]
    cmd += ["-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
            "-movflags", "+faststart"]
    if audio and info["has_audio"]:
        cmd += ["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"]
    else:
        cmd += ["-an"]
    cmd.append(str(dst))
    dur = (float(end) - float(start or 0)) if end else info["duration"] - float(start or 0)
    _run_progress(cmd, dur, job, p0, p1, "Preparando video")
    return probe(dst)


def image_to_jpg(src, dst, w, h):
    run([tool("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), "-vf",
         f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h}", "-q:v", "3", "-frames:v", "1", str(dst)])


def extract_audio(src, dst, rate=16000, mono=True):
    cmd = [tool("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), "-vn", "-ar", str(rate)]
    if mono:
        cmd += ["-ac", "1"]
    run(cmd + [str(dst)])
    return dst


def decode_pcm(src, rate=24000):
    """Devuelve audio mono float32 (numpy) a la frecuencia pedida."""
    import numpy as np
    r = run([tool("ffmpeg"), "-hide_banner", "-loglevel", "error", "-i", str(src), "-f", "f32le", "-ac", "1",
             "-ar", str(rate), "-"], text=False)
    return np.frombuffer(r.stdout, dtype=np.float32)


def write_wav(path, samples, rate):
    import wave
    import numpy as np
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        wf.writeframes(pcm.tobytes())


def thumbnail(src, dst, at, width=240):
    run([tool("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{at:.2f}", "-i", str(src),
         "-frames:v", "1", "-vf", f"scale={width}:-2", "-q:v", "4", str(dst)])


def filmstrip(src, dst, duration, max_frames=90, height=96):
    """Tira de miniaturas (una imagen con todos los cuadros en fila) para la línea de tiempo."""
    count = max(1, min(max_frames, int(math.ceil(duration / 1.0))))
    interval = duration / count
    run([tool("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), "-vf",
         f"fps={1 / interval:.5f},scale=-2:{height},tile={count}x1", "-frames:v", "1", "-q:v", "5", str(dst)])
    return {"count": count, "interval": round(interval, 4)}


def peaks(src, per_second=40):
    """Forma de onda simplificada (0..1) para dibujar la pista de audio."""
    import numpy as np
    pcm = decode_pcm(src, rate=8000)
    if not len(pcm):
        return []
    step = max(1, int(8000 / per_second))
    n = len(pcm) // step
    blocks = np.abs(pcm[: n * step]).reshape(n, step).max(1)
    top = float(blocks.max()) or 1.0
    return [round(float(x) / top, 3) for x in blocks]


# ------------------------------------------------------------ análisis de referencias
def _hex(rgb):
    return "#%02x%02x%02x" % tuple(int(max(0, min(255, c))) for c in rgb)


def _lum(rgb):
    r, g, b = (c / 255 for c in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def palette_from_frames(raw, n_colors=6):
    """Cuantiza los píxeles y agrupa colores parecidos (k-means simple)."""
    import numpy as np
    px = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3).astype(np.float32)
    if len(px) == 0:
        return [], 0.0, 0.0
    rng = np.random.default_rng(7)
    k = n_colors
    centers = px[rng.choice(len(px), size=min(k, len(px)), replace=False)]
    for _ in range(12):
        d = ((px[:, None, :] - centers[None, :, :]) ** 2).sum(-1)
        lab = d.argmin(1)
        for i in range(len(centers)):
            sel = px[lab == i]
            if len(sel):
                centers[i] = sel.mean(0)
    counts = np.bincount(lab, minlength=len(centers))
    order = counts.argsort()[::-1]
    pal = [{"hex": _hex(centers[i]), "share": round(float(counts[i] / len(px)), 3)} for i in order if counts[i]]
    lum = float((0.2126 * px[:, 0] + 0.7152 * px[:, 1] + 0.0722 * px[:, 2]).mean() / 255)
    mx, mn = px.max(1), px.min(1)
    sat = float(np.where(mx > 0, (mx - mn) / np.maximum(mx, 1), 0).mean())
    return pal, lum, sat


def analyze_reference(path, outdir, tag, job=None, p0=0, p1=1, use_whisper=True):
    info = probe(path)
    dur = max(0.1, info["duration"])
    if job:
        job.update(p0, "Detectando cortes de escena…")
    r = subprocess.run([tool("ffmpeg"), "-hide_banner", "-i", str(path), "-an", "-vf",
                        "scale=320:-2,select='gt(scene,0.30)',showinfo", "-f", "null", "-"],
                       capture_output=True, text=True, env=tool_env(), creationflags=NO_WINDOW,
                       encoding="utf-8", errors="replace")
    cuts = [float(x) for x in re.findall(r"pts_time:([\d.]+)", r.stderr)]
    shot = dur / (len(cuts) + 1)

    if job:
        job.update(p0 + (p1 - p0) * .35, "Leyendo colores…")
    n = 14
    raw = run([tool("ffmpeg"), "-hide_banner", "-loglevel", "error", "-i", str(path), "-vf",
               f"fps={n / dur:.4f},scale=40:-2", "-frames:v", str(n), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
              text=False).stdout
    pal, lum, sat = palette_from_frames(raw)

    thumbs = []
    for j, frac in enumerate((0.12, 0.38, 0.62, 0.88)):
        dst = Path(outdir) / f"ref_{tag}_{j}.jpg"
        try:
            thumbnail(path, dst, dur * frac)
            thumbs.append(dst)
        except RuntimeError:
            pass

    wpm, words_n, sample = None, 0, ""
    if use_whisper and info["has_audio"]:
        if job:
            job.update(p0 + (p1 - p0) * .55, "Escuchando la voz con Whisper…")
        from . import stt
        wav = Path(outdir) / f"ref_{tag}.wav"
        extract_audio(path, wav)
        tr = stt.transcribe(wav, model="base")
        words = [w for s in tr["segments"] for w in s["words"]]
        words_n = len(words)
        if words_n >= 5:
            speech = max(1.0, words[-1]["t"] + words[-1]["d"] - words[0]["t"])
            wpm = round(words_n / speech * 60)
        sample = " ".join(s["text"].strip() for s in tr["segments"])[:160]
        wav.unlink(missing_ok=True)

    return {"duration": round(dur, 2), "width": info["width"], "height": info["height"], "cuts": len(cuts),
            "shot": round(shot, 2), "cuts_per_min": round(len(cuts) / dur * 60, 1), "palette": pal,
            "brightness": round(lum, 3), "saturation": round(sat, 3), "wpm": wpm, "words": words_n,
            "sample": sample, "thumbs": [str(t) for t in thumbs]}


def combine_style(profiles):
    """Une varios análisis en una sola guía de estilo para el video nuevo."""
    if not profiles:
        raise ValueError("No hay referencias analizadas.")
    n = len(profiles)
    shot = sum(p["shot"] for p in profiles) / n
    bright = sum(p["brightness"] for p in profiles) / n
    sat = sum(p["saturation"] for p in profiles) / n
    wpms = [p["wpm"] for p in profiles if p.get("wpm")]
    wpm = sum(wpms) / len(wpms) if wpms else None
    vertical = sum(1 for p in profiles if p["height"] > p["width"]) > n / 2
    square = all(abs(p["height"] - p["width"]) < 40 for p in profiles)

    colors = {}
    for p in profiles:
        for c in p["palette"]:
            colors[c["hex"]] = colors.get(c["hex"], 0) + c["share"] / n
    cols = sorted(colors.items(), key=lambda kv: -kv[1])
    rgbs = [(tuple(int(h[i:i + 2], 16) for i in (1, 3, 5)), s) for h, s in cols]

    def satur(rgb):
        return colorsys.rgb_to_hsv(*(c / 255 for c in rgb))[1]
    dark = min(rgbs, key=lambda x: _lum(x[0]))[0]
    bg = tuple(int(c * (0.55 if _lum(dark) > .25 else 1)) for c in dark)
    vivid = sorted(rgbs, key=lambda x: -(satur(x[0]) * 0.7 + x[1] * 0.3 + (0.2 if .25 < _lum(x[0]) < .85 else 0)))
    accent = vivid[0][0] if vivid else (255, 61, 110)
    accent2 = vivid[1][0] if len(vivid) > 1 else (124, 92, 255)
    if satur(accent) < .25:
        accent = (255, 61, 110)
    if satur(accent2) < .2:
        accent2 = (124, 92, 255)
    bg2 = tuple(int(bg[i] * .5 + accent2[i] * .5) for i in range(3))

    pace = "rapido" if shot < 1.8 else "medio" if shot < 3.6 else "lento"
    rate = 0
    if wpm:
        rate = int(max(-15, min(30, (wpm / 165 - 1) * 100)))
    return {
        "pace": pace, "shot": round(shot, 2), "wpm": round(wpm) if wpm else None,
        "format": "vertical" if vertical else ("square" if square else "youtube"),
        "colors": {"bg": _hex(bg), "bg2": _hex(bg2), "accent": _hex(accent), "accent2": _hex(accent2),
                   "text": "#ffffff", "highlight": _hex(accent if _lum(accent) > .45 else (255, 225, 77))},
        "palette": [h for h, _ in cols[:8]],
        "transition": {"rapido": "zoom", "medio": "slide", "lento": "fade"}[pace],
        "trans_dur": {"rapido": .28, "medio": .45, "lento": .75}[pace],
        "chunk": {"rapido": 2, "medio": 3, "lento": 4}[pace],
        "beat": round(max(.7, min(3.5, shot)), 2),
        "dim": round(max(.1, min(.6, bright * .6)), 2),
        "energy": {"rapido": 1.0, "medio": .7, "lento": .45}[pace],
        "rate": f"{rate:+d}%",
        "saturation": round(sat, 2),
    }


def beats(src, rate=11025):
    """Golpes de la música (inicios de sonido fuertes), en segundos. Sencillo y rápido, sin librerías extra."""
    import numpy as np
    pcm = decode_pcm(src, rate)
    hop = 256
    n = len(pcm) // hop
    if n < 20:
        return []
    fr = pcm[: n * hop].reshape(n, hop)
    en = np.log1p(np.sqrt((fr ** 2).mean(1)) * 1000)
    flux = np.maximum(0, np.diff(en, prepend=en[0]))
    win = max(3, int(rate / hop * .8))
    kern = np.ones(win) / win
    mean = np.convolve(flux, kern, mode="same")
    sd = np.sqrt(np.convolve((flux - mean) ** 2, kern, mode="same"))
    thr = mean + sd * 1.2 + 0.02
    out, last, gap = [], -1.0, .25
    for i in range(1, n - 1):
        if flux[i] > thr[i] and flux[i] >= flux[i - 1] and flux[i] >= flux[i + 1]:
            t = i * hop / rate
            if t - last >= gap:
                out.append(round(t, 3))
                last = t
    return out
