// Copia FFmpeg y FFprobe del sistema operativo actual a build/bin (van dentro del instalador).
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'build', 'bin');
fs.mkdirSync(out, { recursive: true });
const ext = process.platform === 'win32' ? '.exe' : '';
const items = [['ffmpeg', require('ffmpeg-static')], ['ffprobe', require('@ffprobe-installer/ffprobe').path]];
for (const [name, src] of items){
  if (!src || !fs.existsSync(src)) throw new Error('No encontré ' + name + ' para esta plataforma.');
  const dst = path.join(out, name + ext);
  fs.copyFileSync(src, dst);
  if (ext === '') fs.chmodSync(dst, 0o755);
  console.log('✔', name, '→', dst);
}
