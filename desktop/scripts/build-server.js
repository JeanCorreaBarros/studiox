// Congela el servidor de Python (Whisper, edge-tts, yt-dlp, numpy…) en un ejecutable con PyInstaller → build/server
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..', '..');
const build = path.resolve(__dirname, '..', 'build');
const py = process.env.PYTHON || (process.platform === 'win32' ? 'py' : 'python3');
const args = ['-m', 'PyInstaller', path.join(root, 'server.py'), '--name', 'studiox-server', '--onedir', '--noconfirm', '--clean',
  '--distpath', path.join(build, 'pyi-dist'), '--workpath', path.join(build, 'pyi-work'), '--specpath', path.join(build, 'pyi-work'),
  '--paths', root, '--collect-submodules', 'backend',
  '--collect-all', 'faster_whisper', '--collect-all', 'ctranslate2', '--collect-all', 'tokenizers',
  '--collect-all', 'edge_tts', '--collect-all', 'yt_dlp', '--collect-data', 'certifi',
  '--exclude-module', 'tkinter', '--exclude-module', 'matplotlib'];
console.log('> ' + py + ' ' + args.join(' '));
execFileSync(py, args, { stdio: 'inherit', cwd: root });
const dst = path.join(build, 'server');
fs.rmSync(dst, { recursive: true, force: true });
fs.renameSync(path.join(build, 'pyi-dist', 'studiox-server'), dst);
console.log('✔ servidor listo en', dst);
