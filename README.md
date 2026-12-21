# StudioX

App de escritorio (Windows y Mac) para crear videos para YouTube, TikTok, Reels y Shorts.

| Estudio | Para qué sirve |
|---|---|
| **Video Lyric** | Tu canción con la letra sincronizada (Whisper), fondo de imagen o video. |
| **Video para redes** | Escribes un guion y sale un video con voz natural (edge-tts) y subtítulos. |
| **Video Animación** | Copia el *estilo* de reels virales de referencia y crea una animación nueva (HyperFrames). |
| **Reel musical** | Editor tipo CapCut: subtítulos automáticos, efectos y transiciones de arrastrar y soltar. |
| **ClipCut** | Pega un link de un video largo y saca sus momentos más virales en vertical. |

## Instalar

Descarga el instalador de la sección **Actions → Instaladores StudioX** (o de **Releases**):

- **Windows:** `StudioX-Setup-x.y.z.exe` → doble clic e instalar.
- **Mac (Apple Silicon o Intel):** `StudioX-x.y.z-arm64.dmg` / `-x64.dmg` → arrastra StudioX a Aplicaciones.
  La app no está firmada por Apple: la primera vez haz **clic derecho → Abrir**.

Usuario de prueba: `demo` / `demo` (inicio de sesión local, no protege datos).

La primera vez que uses Whisper se descarga el modelo de voz (~150 MB) y la primera exportación descarga el navegador de render de HyperFrames.

## Desarrollo

Requisitos: Python 3.11+, Node 22, FFmpeg.

```bash
pip install -r requirements.txt
cd motor && npm install && cd ..
python server.py            # abre http://localhost:8790 en el navegador
# o como app de escritorio:
cd desktop && npm install && npm start
```

### Crear los instaladores

```bash
cd desktop
npm run dist:win    # en Windows → desktop/dist/StudioX-Setup-*.exe
npm run dist:mac    # en Mac     → desktop/dist/StudioX-*.dmg
```

O sube una etiqueta `v1.0.0` (o lanza el flujo a mano en GitHub Actions) y se construyen solos los de Windows y Mac.

## Motor

- [HyperFrames](https://github.com/heygen-com/hyperframes): animaciones y render.
- [FFmpeg](https://ffmpeg.org): cortes, análisis y conversión.
- [faster-whisper](https://github.com/SYSTRAN/faster-whisper): subtítulos y sincronía.
- [edge-tts](https://github.com/rany2/edge-tts): voces.
- [yt-dlp](https://github.com/yt-dlp/yt-dlp): descargas desde links.
- [Lucide](https://lucide.dev): iconos.

Usa solo videos y música que tengas derecho a editar y publicar.
