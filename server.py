"""StudioX - servidor local.

Sirve la app en http://localhost:8790 (solo en este equipo) y ofrece:
  YouTube (yt-dlp) · voces (edge-tts) · subtítulos (Whisper) · cortes y análisis (FFmpeg)
  · animación y render a MP4 (HyperFrames).
"""
import json
import re
import shutil
import sys
import time
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from backend import compose, media, stt, tts
from backend.util import (BASE, DATA, DESCARGAS, PROYECTOS, SUBIDAS, check_id, clean_old, get_job, new_id, project_dir,
                          start_job, tool, upload_path, web_path)

PUERTO = 8790
YT_RE = re.compile(r"^https?://(www\.|m\.|music\.)?(youtube\.com|youtu\.be)/", re.I)
MAX_SUBIDA = 2 * 1024 ** 3
EXT_OK = {".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi", ".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac",
          ".jpg", ".jpeg", ".png", ".webp"}


def sin_colores(t):
    return re.sub(r"\x1b\[[0-9;]*m", "", str(t))


# ------------------------------------------------------------ YouTube
def descargar_audio(url):
    import yt_dlp
    nombre = new_id(10)
    opciones = {"format": "bestaudio[ext=m4a]/bestaudio/best", "outtmpl": str(DESCARGAS / f"{nombre}.%(ext)s"),
                "noplaylist": True, "quiet": True, "no_warnings": True, "noprogress": True,
                "js_runtimes": {"deno": {}, "node": {}}}
    with yt_dlp.YoutubeDL(opciones) as ydl:
        info = ydl.extract_info(url, download=True)
    ruta = Path(info["requested_downloads"][0]["filepath"])
    return {"ok": True, "file": web_path(ruta), "title": info.get("track") or info.get("title") or "",
            "artist": info.get("artist") or info.get("creator") or info.get("uploader") or ""}


# ------------------------------------------------------------ trabajos
def job_asset(job, pid, up, kind, fmt, start, end):
    d = project_dir(pid, create=True)
    src = upload_path(up)
    W, H = compose.FORMATS.get(fmt, (1080, 1920))
    name = new_id(8)
    if kind == "image":
        dst = d / "assets" / f"img_{name}.jpg"
        media.image_to_jpg(src, dst, W, H)
        return {"src": f"assets/{dst.name}", "type": "image", "url": web_path(dst)}
    if kind == "audio":
        dst = d / "assets" / f"audio_{name}.mp3"
        job.update(.2, "Convirtiendo audio…")
        from backend.util import run
        run([tool("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-i", str(src), "-vn", "-c:a", "libmp3lame",
             "-b:a", "192k", str(dst)])
        return {"src": f"assets/{dst.name}", "type": "audio", "duration": media.probe(dst)["duration"], "url": web_path(dst)}
    dst = d / "assets" / f"clip_{name}.mp4"
    info = media.normalize_video(src, dst, W, H, job=job, start=start, end=end, audio=False)
    thumb = d / "assets" / f"clip_{name}.jpg"
    media.thumbnail(dst, thumb, min(1, info["duration"] / 2))
    return {"src": f"assets/{dst.name}", "type": "video", "duration": info["duration"], "url": web_path(dst),
            "thumb": web_path(thumb)}


def job_reference(job, pid, uploads, use_whisper):
    d = project_dir(pid, create=True)
    profiles = []
    n = len(uploads)
    for i, up in enumerate(uploads):
        p0, p1 = i / n, (i + 1) / n
        job.update(p0, f"Analizando referencia {i + 1} de {n}…")
        pr = media.analyze_reference(upload_path(up), d / "assets", f"{i}_{new_id(4)}", job=job, p0=p0, p1=p1,
                                     use_whisper=use_whisper)
        pr["thumbs"] = [web_path(t) for t in pr["thumbs"]]
        profiles.append(pr)
    return {"profiles": profiles, "style": media.combine_style(profiles)}


def job_voice(job, pid, texts, voice, rate, pitch, gap):
    import numpy as np
    d = project_dir(pid, create=True)
    job.update(.05, f"Generando voz para {len(texts)} escenas…")
    res = tts.synth(texts, voice, rate, pitch, d / "assets", prefix=f"voz_{new_id(6)}")
    sr = 24000
    lead, tail = .25, .7
    bufs, scenes, t = [], [], lead
    starts = []
    for i, (mp3, words) in enumerate(res):
        job.update(.4 + .5 * i / len(res), "Uniendo la voz…")
        pcm = media.decode_pcm(mp3, sr)
        bufs.append(pcm)
        starts.append(t)
        t += len(pcm) / sr + gap
        mp3.unlink(missing_ok=True)
    total = t - gap + tail
    out = np.zeros(int(total * sr) + 1, dtype=np.float32)
    for i, pcm in enumerate(bufs):
        a = int(starts[i] * sr)
        out[a:a + len(pcm)] = pcm[: len(out) - a]
    name = f"voz_{new_id(6)}.wav"
    media.write_wav(d / "assets" / name, out, sr)
    for i, (mp3, words) in enumerate(res):
        st = 0 if i == 0 else starts[i] - gap / 2
        en = total if i == len(res) - 1 else starts[i + 1] - gap / 2
        ws = [{"w": w["w"], "t": round(w["t"] + starts[i], 3), "d": w["d"]} for w in tts.attach_punct(texts[i], words)]
        scenes.append({"start": round(st, 3), "end": round(en, 3), "words": ws})
    return {"voice": f"assets/{name}", "url": web_path(d / "assets" / name), "duration": round(total, 3), "scenes": scenes}


def _reel_subs(job, video, model, language, mode, p0, p1):
    """Subtítulos automáticos del video con Whisper. mode: cancion (líneas cortas) o habla (frases)."""
    wav = video.parent / f"voz16k_{new_id(6)}.wav"
    media.extract_audio(video, wav)
    try:
        tr = stt.transcribe(wav, model=model, language=language, job=job, p0=p0, p1=p1)
    finally:
        wav.unlink(missing_ok=True)
    lines = stt.segments_to_lines(tr["segments"], max_words=6 if mode == "cancion" else 10)
    words = [w for s in tr["segments"] for w in s["words"]]
    return lines, words


def job_reel_import(job, pid, up, fmt, model, language, auto, mode):
    d = project_dir(pid, create=True)
    W, H = compose.FORMATS.get(fmt, (1080, 1920))
    src = upload_path(up)
    dst = d / "assets" / "video.mp4"
    for old in (d / "assets").glob("video_look_*.mp4"):
        old.unlink(missing_ok=True)
    info = media.normalize_video(src, dst, W, H, job=job, p0=0, p1=.35)
    dur = info["duration"]
    job.update(.36, "Creando miniaturas y buscando el ritmo…")
    fs = media.filmstrip(dst, d / "assets" / "filmstrip.jpg", dur)
    pk = media.peaks(dst) if info["has_audio"] else []
    bt = media.beats(dst) if info["has_audio"] else []
    lines, words = [], []
    if info["has_audio"] and auto:
        lines, words = _reel_subs(job, dst, model, language, mode, .4, 1)
    return {"source": "assets/video.mp4", "url": web_path(dst), "duration": round(dur, 3), "has_audio": info["has_audio"],
            "filmstrip": {"url": web_path(d / "assets" / "filmstrip.jpg") + f"?v={new_id(4)}", **fs},
            "peaks": pk, "beats": bt, "lines": lines, "words": words}


def job_reel_subs(job, pid, model, language, mode):
    video = project_dir(pid) / "assets" / "video.mp4"
    if not video.exists():
        raise RuntimeError("Primero sube tu video.")
    lines, words = _reel_subs(job, video, model, language, mode, .02, 1)
    return {"lines": lines, "words": words}


def job_align(job, up, lines, model, language):
    src = upload_path(up)
    wav = DESCARGAS / f"align_{new_id(8)}.wav"
    job.update(.03, "Preparando audio…")
    media.extract_audio(src, wav)
    try:
        prompt = " ".join(lines)[:200]
        tr = stt.transcribe(wav, model=model, language=language, job=job, p0=.05, p1=.95, prompt=prompt)
    finally:
        wav.unlink(missing_ok=True)
    words = [w for s in tr["segments"] for w in s["words"]]
    if not words:
        raise RuntimeError("Whisper no encontró voz en el audio.")
    res = stt.align_lines(lines, words)
    return {"lines": res, "found": sum(1 for r in res if r["found"]), "total": len(res)}


def job_transcribe(job, up, model, language):
    wav = DESCARGAS / f"tr_{new_id(8)}.wav"
    media.extract_audio(upload_path(up), wav)
    try:
        tr = stt.transcribe(wav, model=model, language=language, job=job, p0=.05, p1=1)
    finally:
        wav.unlink(missing_ok=True)
    return {"segments": tr["segments"], "lines": stt.segments_to_lines(tr["segments"]), "language": tr["language"]}


def _model(v):
    return v if v in stt.MODELS else "base"


def _lang(v):
    v = str(v or "").strip()
    return v if re.match(r"^[a-z]{2}$", v) else None


# ------------------------------------------------------------ servidor HTTP
class Manejador(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".mjs": "text/javascript",
                      ".mp4": "video/mp4", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4"}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE), **kwargs)

    def translate_path(self, path):
        # videos y proyectos del usuario viven en DATA (fuera de la carpeta de la app instalada)
        clean = path.split("?", 1)[0].split("#", 1)[0]
        if DATA != BASE and (clean.startswith("/descargas/") or clean.startswith("/proyectos/")):
            old = self.directory
            self.directory = str(DATA)
            try:
                return super().translate_path(path)
            finally:
                self.directory = old
        return super().translate_path(path)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("Accept-Ranges", "bytes")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass

    def responder(self, codigo, datos):
        cuerpo = json.dumps(datos, ensure_ascii=False).encode("utf-8")
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(cuerpo)))
        self.end_headers()
        self.wfile.write(cuerpo)

    def ok(self, data):
        return self.responder(200, {"ok": True, **data})

    def fail(self, code, msg):
        return self.responder(code, {"ok": False, "error": msg})

    # ---- archivos con soporte de rangos (necesario para adelantar videos)
    def send_head(self):
        path = self.translate_path(self.path)
        rng = self.headers.get("Range")
        if not rng or not Path(path).is_file():
            return super().send_head()
        m = re.match(r"bytes=(\d*)-(\d*)", rng)
        size = Path(path).stat().st_size
        if not m:
            return super().send_head()
        a = int(m.group(1)) if m.group(1) else max(0, size - int(m.group(2) or 0))
        b = int(m.group(2)) if m.group(1) and m.group(2) else size - 1
        b = min(b, size - 1)
        if a > b:
            self.send_error(416)
            return None
        f = open(path, "rb")
        f.seek(a)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Content-Range", f"bytes {a}-{b}/{size}")
        self.send_header("Content-Length", str(b - a + 1))
        self.end_headers()
        self._range_left = b - a + 1
        return f

    def copyfile(self, source, outputfile):
        left = getattr(self, "_range_left", None)
        if left is None:
            return super().copyfile(source, outputfile)
        try:
            while left > 0:
                chunk = source.read(min(256 * 1024, left))
                if not chunk:
                    break
                outputfile.write(chunk)
                left -= len(chunk)
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
            pass
        self._range_left = None

    def do_GET(self):
        try:
            if self.path == "/api/voices":
                return self.ok({"voices": tts.list_voices()})
            if self.path.startswith("/api/jobs/"):
                return self.ok({"job": get_job(self.path.rsplit("/", 1)[1]).public()})
            if self.path == "/api/status":
                st = {}
                for t in ("ffmpeg", "node", "hyperframes"):
                    try:
                        tool(t)
                        st[t] = True
                    except RuntimeError:
                        st[t] = False
                for mod in ("faster_whisper", "edge_tts", "yt_dlp"):
                    try:
                        __import__(mod)
                        st[mod] = True
                    except ImportError:
                        st[mod] = False
                return self.ok({"tools": st})
        except (ValueError, RuntimeError) as e:
            return self.fail(400, str(e))
        except Exception as e:
            return self.fail(500, sin_colores(e))
        return super().do_GET()

    def do_PUT(self):
        if not self.path.startswith("/api/upload"):
            return self.fail(404, "Ruta no encontrada")
        from urllib.parse import parse_qs, urlparse
        q = parse_qs(urlparse(self.path).query)
        name = (q.get("name") or ["archivo"])[0]
        ext = Path(name).suffix.lower()
        if ext not in EXT_OK:
            return self.fail(400, "Tipo de archivo no permitido: " + ext)
        size = int(self.headers.get("Content-Length", 0))
        if size <= 0 or size > MAX_SUBIDA:
            return self.fail(413, "El archivo está vacío o pesa más de 2 GB.")
        uid = new_id(16)
        dst = SUBIDAS / f"{uid}{ext}"
        left = size
        with open(dst, "wb") as f:
            while left > 0:
                chunk = self.rfile.read(min(1024 * 1024, left))
                if not chunk:
                    break
                f.write(chunk)
                left -= len(chunk)
        if left:
            dst.unlink(missing_ok=True)
            return self.fail(400, "La subida se interrumpió.")
        info = {}
        if ext not in (".jpg", ".jpeg", ".png", ".webp"):
            try:
                info = media.probe(dst)
            except Exception:
                info = {}
        return self.ok({"id": uid, "name": name, "url": web_path(dst), "info": info})

    def do_POST(self):
        try:
            n = int(self.headers.get("Content-Length", 0))
            if n > 8_000_000:
                return self.fail(413, "Petición demasiado grande")
            data = json.loads(self.rfile.read(n) or b"{}")
        except (ValueError, json.JSONDecodeError):
            return self.fail(400, "Petición no válida")
        p = self.path
        try:
            if p == "/api/youtube":
                url = str(data.get("url", "")).strip()
                if not YT_RE.match(url):
                    return self.fail(400, "Eso no parece un link de YouTube.")
                return self.responder(200, descargar_audio(url))
            if p == "/api/tts":  # estudio de redes (voz por escenas)
                texts = data.get("texts", [])
                voice, rate, pitch = str(data.get("voice", "es-MX-DaliaNeural")), str(data.get("rate", "+0%")), str(data.get("pitch", "+0Hz"))
                out = []
                for mp3, words in tts.synth(texts, voice, rate, pitch, DESCARGAS, prefix=f"voz_{new_id(8)}"):
                    out.append({"file": web_path(mp3), "words": words})
                return self.ok({"scenes": out})
            if p == "/api/project/new":
                pid = new_id(12)
                project_dir(pid, create=True)
                return self.ok({"project": pid})
            if p == "/api/project/asset":
                kind = data.get("kind") if data.get("kind") in ("video", "image", "audio") else "video"
                start = float(data["start"]) if data.get("start") not in (None, "") else None
                end = float(data["end"]) if data.get("end") not in (None, "") else None
                j = start_job("asset", job_asset, check_id(data.get("project")), check_id(data.get("upload")), kind,
                              str(data.get("format", "vertical")), start, end)
                return self.ok({"job": j.id})
            if p == "/api/reference/analyze":
                ups = [check_id(u) for u in (data.get("uploads") or [])][:6]
                if not ups:
                    return self.fail(400, "Sube al menos un video de referencia.")
                j = start_job("reference", job_reference, check_id(data.get("project")), ups, bool(data.get("whisper", True)))
                return self.ok({"job": j.id})
            if p == "/api/anim/voice":
                texts = [str(t) for t in data.get("texts", [])]
                voice, rate, pitch = str(data.get("voice", "es-MX-DaliaNeural")), str(data.get("rate", "+0%")), str(data.get("pitch", "+0Hz"))
                texts = tts.validate(texts, voice, rate, pitch)
                gap = max(0.0, min(2.0, float(data.get("gap", .35))))
                j = start_job("voice", job_voice, check_id(data.get("project")), texts, voice, rate, pitch, gap)
                return self.ok({"job": j.id})
            if p == "/api/anim/build":
                cfg = data.get("config") or {}
                check_id(cfg.get("project"))
                return self.ok(compose.build_anim(cfg))
            if p == "/api/reel/import":
                j = start_job("reel", job_reel_import, check_id(data.get("project")), check_id(data.get("upload")),
                              str(data.get("format", "vertical")), _model(data.get("model")), _lang(data.get("language")),
                              bool(data.get("auto", True)), "habla" if data.get("mode") == "habla" else "cancion")
                return self.ok({"job": j.id})
            if p == "/api/reel/subtitles":
                j = start_job("subs", job_reel_subs, check_id(data.get("project")), _model(data.get("model")),
                              _lang(data.get("language")), "habla" if data.get("mode") == "habla" else "cancion")
                return self.ok({"job": j.id})
            if p == "/api/reel/build":
                cfg = data.get("config") or {}
                check_id(cfg.get("project"))
                return self.ok(compose.build_reel(cfg))
            if p == "/api/whisper/align":
                lines = [str(x)[:300] for x in (data.get("lines") or [])][:400]
                if not lines:
                    return self.fail(400, "No hay líneas de letra.")
                j = start_job("align", job_align, check_id(data.get("upload")), lines, _model(data.get("model")),
                              _lang(data.get("language")))
                return self.ok({"job": j.id})
            if p == "/api/whisper/align-words":  # alinea una letra con palabras ya transcritas (rápido)
                lines = [str(x)[:300] for x in (data.get("lines") or []) if str(x).strip()][:400]
                words = [{"w": str(w["w"]), "t": float(w["t"]), "d": float(w.get("d", .3))} for w in (data.get("words") or [])][:20000]
                if not lines or not words:
                    return self.fail(400, "Faltan la letra o la transcripción.")
                res = stt.align_lines(lines, words)
                return self.ok({"lines": [{"text": t, **r} for t, r in zip(lines, res)],
                                "found": sum(1 for r in res if r["found"]), "total": len(res)})
            if p == "/api/whisper/transcribe":
                j = start_job("transcribe", job_transcribe, check_id(data.get("upload")), _model(data.get("model")),
                              _lang(data.get("language")))
                return self.ok({"job": j.id})
            if p == "/api/clipcut":
                from backend import clipcut
                url = str(data.get("url", "")).strip()[:2000]
                up = str(data.get("upload", "")) if not url else ""
                if not url and not up:
                    return self.fail(400, "Pega un link o sube un video.")
                n = max(1, min(12, int(data.get("clips", 5))))
                ln = max(10, min(90, int(data.get("length", 30))))
                fmt = data.get("format") if data.get("format") in ("vertical", "cuadrado", "horizontal") else "vertical"
                frame = "relleno" if data.get("frame") == "relleno" else "recortar"
                model = data.get("model") if data.get("model") in ("tiny", "base", "small") else "base"
                job = start_job("clipcut", clipcut.job_clipcut, url, up, n, ln, fmt, frame, bool(data.get("whisper", True)),
                                model, str(data.get("language", ""))[:5])
                return self.ok({"job": job.id})
            if p == "/api/clipcut/to-reel":
                from backend import clipcut
                return self.ok(clipcut.to_upload(str(data.get("run", "")), str(data.get("file", ""))))
            if p == "/api/render":
                q = data.get("quality") if data.get("quality") in compose.QUALITY else "alta"
                j = start_job("render", compose.render, check_id(data.get("project")), q)
                return self.ok({"job": j.id})
        except (ValueError, RuntimeError) as e:
            return self.fail(400, str(e))
        except ImportError as e:
            return self.fail(500, f"Falta un componente ({e.name}). Abre la app con iniciar.bat.")
        except Exception as e:
            print("Error:", sin_colores(e))
            return self.fail(500, sin_colores(e))
        return self.fail(404, "Ruta no encontrada")


def main():
    clean_old(DESCARGAS, hours=24)
    clean_old(SUBIDAS, hours=48)
    ThreadingHTTPServer.allow_reuse_address = False  # en Windows evita compartir el puerto con otra app
    ThreadingHTTPServer.daemon_threads = True
    servidor, puerto = None, PUERTO
    for puerto in range(PUERTO, PUERTO + 20):
        try:
            servidor = ThreadingHTTPServer(("127.0.0.1", puerto), Manejador)
            break
        except OSError:
            continue
    if servidor is None:
        print("No encontré un puerto libre. Cierra otras apps e inténtalo de nuevo.")
        return
    url = f"http://localhost:{puerto}/"
    print("=" * 54)
    print("STUDIOX_URL=" + url, flush=True)  # lo lee la app de escritorio
    print(" StudioX está funcionando en", url)
    print(" Usuario: demo   Contraseña: demo")
    print(" Deja esta ventana abierta mientras usas la app.")
    print("=" * 54)
    if "--sin-navegador" not in sys.argv:
        webbrowser.open(url)
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
