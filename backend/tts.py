"""Voces gratis con edge-tts (Microsoft Edge), con tiempos por palabra."""
import asyncio
import re

VOZ_RE = re.compile(r"^[a-z]{2,3}-[A-Z]{2}-[A-Za-z]+Neural$")
PCT_RE = re.compile(r"^[+-]\d{1,3}%$")
HZ_RE = re.compile(r"^[+-]\d{1,3}Hz$")
MAX_ESCENAS, MAX_CARACTERES = 60, 3000
_voices = None


def list_voices():
    global _voices
    if _voices is None:
        import edge_tts
        vs = asyncio.run(edge_tts.list_voices())
        _voices = sorted(({"id": v["ShortName"], "locale": v["Locale"], "gender": v["Gender"]}
                          for v in vs if v["Locale"][:2] in ("es", "en", "pt")),
                         key=lambda v: (v["locale"][:2] != "es", v["locale"], v["id"]))
    return _voices


def validate(texts, voice, rate, pitch):
    texts = [str(t).strip() for t in texts if str(t).strip()]
    if not texts:
        raise ValueError("No hay texto para convertir en voz.")
    if len(texts) > MAX_ESCENAS or any(len(t) > MAX_CARACTERES for t in texts):
        raise ValueError(f"Máximo {MAX_ESCENAS} escenas de {MAX_CARACTERES} caracteres.")
    if not VOZ_RE.match(voice) or not PCT_RE.match(rate) or not HZ_RE.match(pitch):
        raise ValueError("Voz, velocidad o tono no válidos.")
    return texts


async def _one(text, voice, rate, pitch, dst):
    import edge_tts
    com = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch, boundary="WordBoundary")
    words = []
    with open(dst, "wb") as f:
        async for ch in com.stream():
            if ch["type"] == "audio":
                f.write(ch["data"])
            elif ch["type"] == "WordBoundary":
                words.append({"w": ch["text"], "t": round(ch["offset"] / 1e7, 3), "d": round(ch["duration"] / 1e7, 3)})
    return words


def synth(texts, voice, rate, pitch, outdir, prefix="voz"):
    """Genera un mp3 por texto. Devuelve [(ruta, palabras)]."""
    texts = validate(texts, voice, rate, pitch)

    async def all_():
        res = []
        for i, t in enumerate(texts):
            dst = outdir / f"{prefix}_{i}.mp3"
            res.append((dst, await _one(t, voice, rate, pitch, dst)))
        return res
    return asyncio.run(all_())


def attach_punct(text, words):
    """edge-tts devuelve las palabras sin signos: los recupera del texto original."""
    low, pos, out = text.lower(), 0, []
    for w in words:
        i = low.find(w["w"].lower(), pos)
        if i < 0:
            out.append(w)
            continue
        e, b = i + len(w["w"]), i - 1
        tail = head = ""
        while e < len(text) and text[e] in ".,!?;:…»”\"')]":
            tail += text[e]
            e += 1
        while b >= pos and text[b] in "¡¿«“\"([":
            head = text[b] + head
            b -= 1
        pos = e
        out.append({**w, "w": head + text[i:i + len(w["w"])] + tail})
    return out
