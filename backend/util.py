"""Rutas, herramientas externas (FFmpeg, Node/HyperFrames) y trabajos en segundo plano."""
import glob
import os
import re
import shutil
import subprocess
import threading
import time
import traceback
import uuid
from pathlib import Path

# BASE = páginas y estilos de la app (solo lectura cuando está instalada)
# DATA = videos, descargas y proyectos del usuario (en la app de escritorio: carpeta de datos del usuario)
BASE = Path(os.environ.get("STUDIOX_APP") or Path(__file__).resolve().parent.parent)
DATA = Path(os.environ.get("STUDIOX_DATA") or BASE)
DESCARGAS = DATA / "descargas"
SUBIDAS = DESCARGAS / "subidas"
PROYECTOS = DATA / "proyectos"
MOTOR = Path(os.environ.get("STUDIOX_MOTOR") or BASE / "motor")
IS_WIN = os.name == "nt"
ID_RE = re.compile(r"^[a-f0-9]{8,32}$")
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

for d in (DESCARGAS, SUBIDAS, PROYECTOS):
    d.mkdir(parents=True, exist_ok=True)


def new_id(n=12):
    return uuid.uuid4().hex[:n]


def check_id(value):
    value = str(value or "")
    if not ID_RE.match(value):
        raise ValueError("Identificador no válido.")
    return value


def upload_path(upload_id):
    upload_id = check_id(upload_id)
    found = list(SUBIDAS.glob(upload_id + ".*"))
    if not found:
        raise ValueError("No encontré el archivo subido. Vuelve a subirlo.")
    return found[0]


def project_dir(pid, create=False):
    d = PROYECTOS / check_id(pid)
    if create:
        (d / "assets").mkdir(parents=True, exist_ok=True)
    elif not d.exists():
        raise ValueError("El proyecto no existe. Vuelve a empezar.")
    return d


def web_path(p):
    """Convierte una ruta del proyecto en URL servida por el servidor."""
    p = Path(p).resolve()
    for root in (DATA.resolve(), BASE.resolve()):
        try:
            return "/" + p.relative_to(root).as_posix()
        except ValueError:
            continue
    raise ValueError("Ruta fuera de la app.")


def clean_old(folder, hours=48):
    limit = time.time() - hours * 3600
    for f in Path(folder).iterdir():
        try:
            if f.stat().st_mtime < limit:
                shutil.rmtree(f) if f.is_dir() else f.unlink()
        except OSError:
            pass


# ------------------------------------------------------------ herramientas
_tools = {}


def _find_exe(name):
    env = os.environ.get("STUDIOX_" + name.upper())   # binarios que trae la app de escritorio
    if env and os.path.exists(env):
        return env
    exe = shutil.which(name)
    if exe:
        return exe
    local = os.environ.get("LOCALAPPDATA", "")
    pats = [
        os.path.join(local, "Microsoft", "WinGet", "Links", name + ".exe"),
        os.path.join(local, "Microsoft", "WinGet", "Packages", "Gyan.FFmpeg*", "*", "bin", name + ".exe"),
        os.path.join(local, "Microsoft", "WinGet", "Packages", "*FFmpeg*", "*", "bin", name + ".exe"),
        r"C:\ffmpeg\bin\%s.exe" % name,
    ]
    for pat in pats:
        hits = glob.glob(pat)
        if hits:
            return hits[0]
    return None


def tool(name):
    if name not in _tools:
        if name in ("ffmpeg", "ffprobe"):
            _tools[name] = _find_exe(name)
        elif name == "node":
            local = MOTOR / "node_modules" / "node" / "bin" / ("node.exe" if IS_WIN else "node")
            _tools[name] = os.environ.get("STUDIOX_NODE") or (str(local) if local.exists() else shutil.which("node"))
        elif name == "hyperframes":
            hf = MOTOR / "node_modules" / "hyperframes" / "bin" / "hyperframes.mjs"
            _tools[name] = str(hf) if hf.exists() else None
    if not _tools[name]:
        msg = {
            "ffmpeg": "Falta FFmpeg. Instálalo con: winget install Gyan.FFmpeg (Mac: brew install ffmpeg)",
            "ffprobe": "Falta FFprobe (viene con FFmpeg). Instálalo con: winget install Gyan.FFmpeg",
            "node": "Falta Node.js. Abre la app con iniciar.bat.",
            "hyperframes": "Falta HyperFrames. Abre la app con iniciar.bat.",
        }[name]
        raise RuntimeError(msg)
    return _tools[name]


def tool_env():
    env = dict(os.environ)
    ff = _find_exe("ffmpeg")
    if ff:
        env["PATH"] = os.path.dirname(ff) + os.pathsep + env.get("PATH", "")
        env["HYPERFRAMES_FFMPEG_PATH"] = ff
    fp = _find_exe("ffprobe")
    if fp:
        env["HYPERFRAMES_FFPROBE_PATH"] = fp
    if os.environ.get("STUDIOX_NODE"):
        env["ELECTRON_RUN_AS_NODE"] = "1"   # la app de escritorio usa Electron como Node
    env["HYPERFRAMES_NO_UPDATE_CHECK"] = "1"
    env["DO_NOT_TRACK"] = "1"
    return env


def run(cmd, timeout=None, text=True):
    """Ejecuta un comando y devuelve el resultado; lanza error legible si falla."""
    r = subprocess.run(cmd, capture_output=True, text=text, timeout=timeout, env=tool_env(),
                       creationflags=NO_WINDOW, encoding="utf-8" if text else None, errors="replace" if text else None)
    if r.returncode != 0:
        err = (r.stderr or "")[-600:] if text else r.stderr[-600:].decode("utf-8", "replace")
        raise RuntimeError(f"{Path(cmd[0]).stem} falló: {err.strip()}")
    return r


# ------------------------------------------------------------ trabajos
JOBS = {}
_jobs_lock = threading.Lock()


class Job:
    def __init__(self, kind):
        self.id = new_id(16)
        self.kind = kind
        self.status = "running"
        self.progress = 0.0
        self.message = "Iniciando…"
        self.result = None
        self.error = None
        self.created = time.time()

    def update(self, progress=None, message=None):
        if progress is not None:
            self.progress = max(0.0, min(1.0, float(progress)))
        if message is not None:
            self.message = message

    def public(self):
        return {"id": self.id, "kind": self.kind, "status": self.status, "progress": round(self.progress, 3),
                "message": self.message, "result": self.result, "error": self.error}


def start_job(kind, fn, *args):
    job = Job(kind)
    with _jobs_lock:
        old = [k for k, j in JOBS.items() if time.time() - j.created > 6 * 3600]
        for k in old:
            JOBS.pop(k, None)
        JOBS[job.id] = job

    def runner():
        try:
            job.result = fn(job, *args)
            job.progress, job.status, job.message = 1.0, "done", "Listo"
        except Exception as e:  # el error se muestra al usuario
            traceback.print_exc()
            job.status, job.error = "error", str(e)
    threading.Thread(target=runner, daemon=True).start()
    return job


def get_job(job_id):
    job = JOBS.get(str(job_id))
    if not job:
        raise ValueError("Trabajo no encontrado.")
    return job
