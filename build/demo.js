// Junta la interfaz real con datos de ejemplo en una sola página web para enseñarla.
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// Hace de proceso principal: mismas respuestas que el programa en modo ejemplo.
function fakePanel(lib, version) {
  const data = lib.demo();
  const listeners = [];
  const settings = { name: '', autostart: true, mail: { type: 'none', user: '', host: '', port: 993, web: '' }, calendar: { type: 'none' } };
  const state = async () => structuredClone({ demo: true, ...lib.view(data), calendars: [], errors: {}, connected: { mail: true, calendar: true, tasks: true }, canAdd: true, updatedAt: new Date().toISOString(), settings, version, newVersion: null });
  const push = async () => { const s = await state(); listeners.forEach((fn) => fn(s)); };
  const act = async (action, payload) => {
    try { const message = lib.act(data, action, payload); await push(); return { message }; } catch (err) { return { error: err.message }; }
  };
  window.panel = {
    state, refresh: push, onState: (fn) => listeners.push(fn),
    openMail() {}, openItem() {}, openCalendar() {},
    async setName(name) { settings.name = name.trim(); await push(); return {}; },
    chooseMn: async () => ({ error: 'El archivo de MN Program se elige en el programa instalado.' }),
    appPassword() {}, update() {},
    async save(input) {
      settings.name = input.name.trim(); settings.autostart = input.autostart;
      await push();
      return input.mail.type === 'none' && input.calendar.type === 'none' ? { errors: {} } : { error: 'En esta demo no se conecta ninguna cuenta. Eso se hace en el programa instalado.' };
    },
    add: (input) => act(input.kind === 'task' ? 'addTask' : 'addEvent', input),
    office: act,
    complete: (id) => act('moveTask', { id, status: 'Hecha' }),
  };
  // Una página web no debe recoger cuentas ni contraseñas.
  new MutationObserver(() => {
    for (const i of document.querySelectorAll('[name=user],[name=password],[name=host],[name=port],[name=web],[name=url]')) { i.disabled = true; i.placeholder = 'Solo en el programa instalado'; }
  }).observe(document, { childList: true, subtree: true });
}

const narrow = `
body { color-scheme: light; }
@media (max-width: 620px) {
  body { display: block; height: auto; }
  aside { padding: 12px; }
  .brand { padding: 0 8px 8px; }
  nav { display: flex; flex-wrap: wrap; }
  nav button { gap: 6px; }
  .foot { display: none; }
  .title { flex-wrap: wrap; }
}`;
const { version } = JSON.parse(read('package.json'));
const body = read('src/ui/index.html').match(/<body>([\s\S]*)<script src/)[1];
const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Demo del Panel de Oficina</title>
<meta name="claude:search" content="Demo interactiva de un panel de oficina para Windows, con datos de ejemplo. Reúne agenda semanal, correos, tablero de tareas, fichas de cliente, expedientes, cobros, fichajes y carga de trabajo del equipo, con un buscador general. Se pueden añadir y cambiar cosas. Barra lateral oscura y tarjetas blancas.">
<style>
${read('src/ui/style.css')}${narrow}
</style>
</head>
<body>${body}<script>
(${fakePanel})((() => {
const module = {};
${read('src/sources/demo.js')}
return module.exports;
})(), ${JSON.stringify(version)});
</script>
<script>
{
${read('src/ui/office.js')}
${read('src/ui/app.js')}
}
</script>
</body>
</html>
`;
fs.mkdirSync(path.join(__dirname, '..', 'dist-demo'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '..', 'dist-demo', 'index.html'), html);
