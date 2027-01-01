// Actualizaciones: se descargan solas y se instalan cuando la ventana está cerrada
// (el programa sigue junto al reloj) o cuando la persona pulsa "Actualizar ahora".
const CHECK_MS = 4 * 60 * 60 * 1000;
const HIDDEN_WAIT_MS = 10 * 1000;

function createUpdates({ updater, isHidden, beforeInstall, onReady, log = () => {} }) {
  let version = null, installing = false, timer;
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('error', (err) => { installing = false; log(err); }); // sin internet: se prueba en la siguiente consulta
  updater.on('update-downloaded', (info) => { version = info.version; onReady(version); windowHidden(); });

  const check = () => Promise.resolve(updater.checkForUpdates()).catch(log);
  function install(reopenHidden = false) {
    if (!version || installing) return;
    installing = true;
    beforeInstall(reopenHidden);
    updater.quitAndInstall(true, true); // sin asistente, y se vuelve a abrir
  }
  function windowHidden() {
    clearTimeout(timer);
    if (version) timer = setTimeout(() => { if (isHidden()) install(true); }, HIDDEN_WAIT_MS);
  }
  return { check, install, windowHidden, version: () => version, start() { check(); setInterval(check, CHECK_MS); } };
}
module.exports = { createUpdates, HIDDEN_WAIT_MS };
