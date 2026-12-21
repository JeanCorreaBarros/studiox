"""Whisper (faster-whisper): transcripción con tiempos por palabra y alineación de letras."""
import re
import threading
import unicodedata
from difflib import SequenceMatcher

_models = {}
_lock = threading.Lock()
MODELS = ("tiny", "base", "small", "medium")


def _model(name):
    from faster_whisper import WhisperModel
    if name not in MODELS:
        name = "base"
    if name not in _models:
        _models[name] = WhisperModel(name, device="cpu", compute_type="int8")
    return _models[name]


def transcribe(path, model="base", language=None, job=None, p0=0.0, p1=1.0, prompt=None):
    """Devuelve {language, duration, segments:[{start,end,text,words:[{w,t,d}]}]}."""
    with _lock:
        if job:
            job.update(p0, "Cargando Whisper (la primera vez descarga el modelo)…")
        m = _model(model)
        from .media import decode_pcm  # FFmpeg decodifica: evita depender de PyAV
        audio = decode_pcm(path, 16000)
        if not len(audio):
            return {"language": language or "", "duration": 0, "segments": []}
        segs, info = m.transcribe(audio, language=language or None, word_timestamps=True, beam_size=5,
                                  condition_on_previous_text=False, vad_filter=False, initial_prompt=prompt or None)
        out = []
        for s in segs:
            words = [{"w": w.word.strip(), "t": round(w.start, 3), "d": round(max(0.05, w.end - w.start), 3)}
                     for w in (s.words or []) if w.word.strip()]
            out.append({"start": round(s.start, 3), "end": round(s.end, 3), "text": s.text.strip(), "words": words})
            if job and info.duration:
                job.update(p0 + (p1 - p0) * min(1, s.end / info.duration),
                           f"Transcribiendo con Whisper… {int(min(1, s.end / info.duration) * 100)}%")
    return {"language": info.language, "duration": round(info.duration, 2), "segments": out}


def _norm(s):
    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9ñ]", "", s)


def align_lines(lines, words):
    """Ubica cada línea de la letra en la transcripción. Devuelve [{t, end, words}] (t puede ser None)."""
    tw = [_norm(w["w"]) for w in words]
    pos, res = 0, []
    for line in lines:
        lt = [x for x in (_norm(t) for t in str(line).split()) if x]
        if not lt:
            res.append(None)
            continue
        n, target = len(lt), " ".join(lt)
        best_r, best_i = 0.0, None
        for i in range(pos, min(len(tw), pos + 120)):
            for span in (n - 1, n, n + 1):
                if span < 1 or i + span > len(tw):
                    continue
                r = SequenceMatcher(None, target, " ".join(tw[i:i + span])).ratio()
                r -= (i - pos) * 0.0015  # prefiere lo más cercano
                if r > best_r:
                    best_r, best_i, best_n = r, i, span
        if best_i is not None and best_r >= 0.42:
            seg = words[best_i:best_i + best_n]
            res.append({"t": seg[0]["t"], "end": seg[-1]["t"] + seg[-1]["d"], "words": seg})
            pos = best_i + max(1, best_n - 1)
        else:
            res.append(None)
    # rellena las líneas no encontradas interpolando entre vecinas
    known = [i for i, r in enumerate(res) if r]
    out = []
    for i, r in enumerate(res):
        if r:
            out.append({"t": r["t"], "end": r["end"], "found": True, "words": r["words"]})
            continue
        prev = max((k for k in known if k < i), default=None)
        nxt = min((k for k in known if k > i), default=None)
        if prev is not None and nxt is not None:
            a, b = res[prev]["end"], res[nxt]["t"]
            t = a + (b - a) * (i - prev) / (nxt - prev)
        elif prev is not None:
            t = res[prev]["end"] + 2.5 * (i - prev)
        elif nxt is not None:
            t = max(0, res[nxt]["t"] - 2.5 * (nxt - i))
        else:
            t = 2.5 * i
        out.append({"t": round(t, 3), "end": round(t + 2, 3), "found": False, "words": []})
    return out


def segments_to_lines(segments, max_words=7):
    """Convierte los segmentos de Whisper en líneas cortas para subtítulos."""
    lines = []
    for s in segments:
        ws = s["words"]
        if not ws:
            continue
        cur = []
        for w in ws:
            cur.append(w)
            if len(cur) >= max_words or re.search(r"[.,!?;:…]$", w["w"]):
                if len(cur) >= 3 or w is ws[-1]:
                    lines.append(cur)
                    cur = []
        if cur:
            lines.append(cur)
    return [{"text": " ".join(w["w"] for w in ln), "t": ln[0]["t"], "end": ln[-1]["t"] + ln[-1]["d"], "words": ln}
            for ln in lines]
