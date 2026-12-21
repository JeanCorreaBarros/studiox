// electron-builder no copia node_modules en extraResources: aquí se copia el motor HyperFrames completo.
const fs = require('fs');
const path = require('path');
const SKIP = /[\\/]node_modules[\\/](node|node-bin-setup|node-(win|darwin|linux)-(x64|arm64))([\\/]|$)/;
exports.default = async function (ctx){
  const src = path.resolve(__dirname, '..', '..', 'motor', 'node_modules');
  const res = ctx.electronPlatformName === 'darwin'
    ? path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
    : path.join(ctx.appOutDir, 'resources');
  const dst = path.join(res, 'motor', 'node_modules');
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true, verbatimSymlinks: true, filter: s => !SKIP.test(s) });
  console.log('  • motor HyperFrames copiado →', dst);
};
