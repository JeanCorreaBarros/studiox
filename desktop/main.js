// StudioX · app de escritorio (Windows y Mac). Arranca el motor local y abre la ventana.
const { app, BrowserWindow, shell, dialog, Menu } = require('electron');
const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

const IS_WIN = process.platform === 'win32';
const ROOT = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '..');
const WEB = app.isPackaged ? path.join(ROOT, 'web') : ROOT;
const MOTOR = path.join(ROOT, 'motor');
const BIN = app.isPackaged ? path.join(ROOT, 'bin') : path.join(__dirname, 'build', 'bin');

let server = null, win = null, splash = null, url = null, quitting = false;

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win){ if (win.isMinimized()) win.restore(); win.focus(); } });

function serverCommand(){
  const exe = path.join(ROOT, 'server', IS_WIN ? 'studiox-server.exe' : 'studiox-server');
  if (app.isPackaged) return { cmd: exe, args: ['--sin-navegador'] };
  // modo desarrollo: usa el Python del sistema
  return { cmd: IS_WIN ? 'py' : 'python3', args: ['-u', path.join(ROOT, 'server.py'), '--sin-navegador'] };
}

function bin(name){
  const f = path.join(BIN, IS_WIN ? name + '.exe' : name);
  return fs.existsSync(f) ? f : '';
}

function startServer(){
  return new Promise((resolve, reject) => {
    const data = path.join(app.getPath('userData'), 'datos');
    fs.mkdirSync(data, { recursive: true });
    const env = {
      ...process.env,
      STUDIOX_APP: WEB, STUDIOX_DATA: data, STUDIOX_MOTOR: MOTOR,
      PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1',
      HYPERFRAMES_NO_UPDATE_CHECK: '1', DO_NOT_TRACK: '1',
    };
    if (app.isPackaged) env.STUDIOX_NODE = process.execPath;   // Electron hace de Node para HyperFrames
    if (bin('ffmpeg')) env.STUDIOX_FFMPEG = bin('ffmpeg');
    if (bin('ffprobe')) env.STUDIOX_FFPROBE = bin('ffprobe');
    const { cmd, args } = serverCommand();
    server = spawn(cmd, args, { env, cwd: app.isPackaged ? path.dirname(cmd) : ROOT, windowsHide: true });
    let out = '', done = false;
    const timer = setTimeout(() => { if (!done){ done = true; reject(new Error('El motor tardó demasiado en arrancar.\n\n' + out.slice(-1500))); } }, 90000);
    const onData = d => {
      out += d.toString();
      const m = out.match(/STUDIOX_URL=(\S+)/);
      if (m && !done){ done = true; clearTimeout(timer); resolve(m[1]); }
    };
    server.stdout.on('data', onData);
    server.stderr.on('data', d => { out += d.toString(); });
    server.on('error', e => { if (!done){ done = true; clearTimeout(timer); reject(e); } });
    server.on('exit', code => {
      if (!done){ done = true; clearTimeout(timer); reject(new Error(`El motor se cerró (código ${code}).\n\n` + out.slice(-1500))); }
      else if (!quitting){ dialog.showErrorBox('StudioX', 'El motor de StudioX se detuvo. Vuelve a abrir la app.\n\n' + out.slice(-800)); app.quit(); }
    });
  });
}

function stopServer(){
  if (!server || server.exitCode != null) return;
  if (IS_WIN) execFile('taskkill', ['/pid', String(server.pid), '/T', '/F'], () => {});
  else server.kill('SIGTERM');
}

function createSplash(){
  splash = new BrowserWindow({ width: 420, height: 320, frame: false, resizable: false, transparent: false,
    backgroundColor: '#0b0c10', show: true, alwaysOnTop: true, webPreferences: { contextIsolation: true } });
  splash.loadFile(path.join(__dirname, 'splash.html'));
}

function createWindow(){
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 680, show: false, backgroundColor: '#0b0c10',
    title: 'StudioX', icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadURL(url + 'index.html');
  win.once('ready-to-show', () => { if (splash){ splash.destroy(); splash = null; } win.maximize(); win.show(); });
  // los links externos se abren en el navegador; la app solo navega dentro de StudioX
  win.webContents.setWindowOpenHandler(({ url: u }) => { if (!u.startsWith(url)) shell.openExternal(u); return { action: u.startsWith(url) ? 'allow' : 'deny' }; });
  win.webContents.on('will-navigate', (e, u) => { if (!u.startsWith(url)){ e.preventDefault(); shell.openExternal(u); } });
  // descargas (Descargar MP4): pregunta dónde guardar
  win.webContents.session.on('will-download', (e, item) => {
    item.setSaveDialogOptions({ title: 'Guardar video', defaultPath: path.join(app.getPath('videos'), item.getFilename()) });
  });
  win.on('closed', () => { win = null; });
}

function buildMenu(){
  const tpl = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: 'Archivo', submenu: [
      { label: 'Abrir carpeta de mis videos y proyectos', click: () => shell.openPath(path.join(app.getPath('userData'), 'datos')) },
      { type: 'separator' }, IS_WIN ? { role: 'quit', label: 'Salir' } : { role: 'close' } ] },
    { label: 'Editar', submenu: [{ role: 'undo', label: 'Deshacer' }, { role: 'redo', label: 'Rehacer' }, { type: 'separator' },
      { role: 'cut', label: 'Cortar' }, { role: 'copy', label: 'Copiar' }, { role: 'paste', label: 'Pegar' }, { role: 'selectAll', label: 'Seleccionar todo' }] },
    { label: 'Ver', submenu: [{ role: 'reload', label: 'Recargar' }, { role: 'togglefullscreen', label: 'Pantalla completa' },
      { role: 'zoomIn', label: 'Acercar' }, { role: 'zoomOut', label: 'Alejar' }, { role: 'resetZoom', label: 'Tamaño normal' },
      { type: 'separator' }, { role: 'toggleDevTools', label: 'Herramientas de desarrollo' }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

app.whenReady().then(async () => {
  buildMenu();
  createSplash();
  try {
    url = await startServer();
    createWindow();
  } catch (e){
    if (splash) splash.destroy();
    dialog.showErrorBox('StudioX no pudo arrancar', String(e.message || e));
    app.quit();
  }
});
app.on('window-all-closed', () => { app.quit(); });
app.on('activate', () => { if (!win && url) createWindow(); });
app.on('before-quit', () => { quitting = true; stopServer(); });
app.on('will-quit', stopServer);
