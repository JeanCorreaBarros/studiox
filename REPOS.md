# Repos gratis en GitHub para voces, animación y creación de video

Lista para hacer crecer **StudioX**. ⭐ = recomendado para tu app.
Revisa siempre la licencia antes de usar algo en videos que vas a monetizar.

---

## 1. Voces con IA (alternativas gratis a ElevenLabs)

| Repo | Qué es | Español | Clonar voz | Necesita GPU | Nota |
|---|---|---|---|---|---|
| ⭐ **edge-tts** · github.com/rany2/edge-tts | Voces neuronales de Microsoft Edge | Sí (45 voces) | No | No | **Ya está integrado en tu app.** Necesita internet. |
| ⭐ **Kokoro** · github.com/hexgrad/kokoro | Modelo pequeño (82M) y muy natural | Sí | No | No (corre en CPU) | Apache 2.0, funciona sin internet. |
| ⭐ **Chatterbox** · github.com/resemble-ai/chatterbox | Voz expresiva con clonación | Sí (23 idiomas) | Sí | Recomendada | Licencia MIT. Según su README, el proyecto ya no recibe mantenimiento. |
| **Voicebox** (buscar "voicebox open source elevenlabs") | App local que junta 7 motores de voz | Según el motor | Sí (Qwen3-TTS) | Recomendada | La experiencia más parecida a ElevenLabs. |
| **Qwen3-TTS** (Alibaba) | Voz y clonación de alta calidad | Por confirmar | Sí | Sí | Comprueba en su repo que soporta español. |
| **F5-TTS** · github.com/SWivid/F5-TTS | Clonación con pocos segundos de audio | Con modelos de la comunidad | Sí | Sí | Muy bueno para clonar tu propia voz. |
| **Coqui XTTS-v2** · github.com/idiap/coqui-ai-TTS | Clásico de clonación multilenguaje | Sí | Sí | Recomendada | La licencia del modelo XTTS no permite uso comercial. |
| **Piper** · github.com/OHF-Voice/piper1-gpl | Voces rápidas y ligeras sin internet | Sí | No | No | Ideal para PCs sencillas. |

**Siguiente paso sugerido:** agregar Kokoro como "voz sin internet" y Chatterbox o F5-TTS para **clonar tu propia voz**, con el mismo `/api/tts` que ya usa la app.

---

## 2. Animación y video por código (motion graphics)

| Repo | Qué es | Nota |
|---|---|---|
| ⭐ **Revideo** · github.com/redotvideo/revideo | Videos con TypeScript, basado en Motion Canvas | Open source (MIT), pensado para generar videos automáticamente. |
| ⭐ **Motion Canvas** · github.com/motion-canvas/motion-canvas | Animaciones con código y editor visual | Muy bueno para explicaciones y animaciones de texto. |
| **HyperFrames** (HeyGen) · github.com/heygen-com/hyperframes | Composición de video con HTML | Apache 2.0, apto para agentes de IA. |
| **Remotion** · github.com/remotion-dev/remotion | Videos con React | Muy popular, pero *source-available*: las empresas pagan licencia. |
| **Manim** · github.com/ManimCommunity/manim | Animaciones matemáticas o educativas (Python) | Para videos tipo explicación. |
| **Lottie** · github.com/airbnb/lottie-web | Animaciones vectoriales (stickers, íconos animados) | Se podrían agregar como stickers sobre tus videos. |

---

## 3. Creadores automáticos de videos (TikTok, Shorts, Reels)

| Repo | Qué hace | Nota |
|---|---|---|
| ⭐ **MoneyPrinterTurbo** · github.com/harry0703/MoneyPrinterTurbo | Tema → guion con IA → voz → clips de stock → subtítulos → video | Usa edge-tts como tu app. Buena referencia de funciones. |
| ⭐ **OpenShorts** · github.com/mutonby/openshorts | Convierte videos largos (podcasts, entrevistas) en clips 9:16 | MIT. Puede publicar directo en TikTok, Reels y Shorts. |
| **Short Video Maker** · github.com/gyoridavid/short-video-maker | Genera shorts a partir de texto | Usa Kokoro, Whisper y Remotion. |
| **VML** · github.com/cstrp/vml | Librería para automatizar videos | MIT. Usa FFmpeg, Whisper y Kokoro. |
| **Tema "shorts-maker"** · github.com/topics/shorts-maker | Colección de proyectos que recortan videos largos en verticales | Para explorar más opciones. |

---

## 4. Herramientas de apoyo

| Repo | Para qué |
|---|---|
| **Whisper** · github.com/openai/whisper (o **faster-whisper**) | Sacar la letra o los subtítulos de un audio automáticamente, con tiempos. Así ya no tendrías que sincronizar a mano. |
| **yt-dlp** · github.com/yt-dlp/yt-dlp | Ya está integrado: baja el audio de links de YouTube. |
| **FFmpeg** · ffmpeg.org | Convertir y unir videos, o exportar más rápido que en tiempo real. |
| **Demucs** · github.com/facebookresearch/demucs | Separar la voz de la música (pistas karaoke). |

---

### Ideas para las próximas versiones de tu app
1. **Sincronización automática de la letra** con Whisper: subes la canción y las líneas se ponen solas en su tiempo.
2. **Clonar tu voz** con Chatterbox o F5-TTS para narrar tus videos con tu propia voz.
3. **Clips de stock automáticos** (Pexels o Pixabay, con API gratis) para las escenas sin imagen.
4. **Exportar más rápido** con FFmpeg en el servidor, en vez de grabar en tiempo real.

*Fuentes revisadas el 21/12/2026: listados de AlternativeTo, Pinggy, DEV Community y los temas de GitHub "shorts-maker" y "remotion-alternative". Las estrellas y el estado de cada repo pueden cambiar: revísalos antes de usarlos.*

## Integrado en StudioX

| Herramienta | Para qué se usa en StudioX |
|---|---|
| **HyperFrames** (heygen-com/hyperframes) | Animaciones y render final a MP4 en *Video Animación* y *Reel musical*. Telemetría desactivada. |
| **FFmpeg** | Cortes, ajuste al formato (9:16, 16:9…), looks de color, miniaturas, análisis de cortes y colores de las referencias. |
| **Whisper** (faster-whisper) | Subtítulos automáticos, letra de tu video cantando, sincronización automática en *Video Lyric*, velocidad de voz de las referencias. |
| **edge-tts** | Voces gratis (45 en español) para *Video para redes* y *Video Animación*. |
| **yt-dlp** | Audio desde links de YouTube. |
