// Crea el instalador de Windows. Desde Linux no hace falta Wine: usa el lector de
// desinstaladores que electron-builder ya trae para macOS.
// `node build/dist.js --prueba` crea una versión vieja que busca actualizaciones en este ordenador.
if (process.platform === 'linux') {
  require('app-builder-lib/out/util/macosVersion').isMacOsCatalina = () => true;
}
const { build, Platform, Arch } = require('electron-builder');
const old = process.argv.includes('--prueba') && {
  extraMetadata: { version: '0.0.1' },
  directories: { output: 'dist-prueba' },
  publish: [{ provider: 'generic', url: 'http://127.0.0.1:8099' }],
};
build({ targets: Platform.WINDOWS.createTarget('nsis', Arch.x64), publish: 'never', ...(old && { config: old }) })
  .catch((err) => { console.error(err); process.exit(1); });
