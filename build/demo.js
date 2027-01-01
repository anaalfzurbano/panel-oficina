// Junta la interfaz real con datos de ejemplo en una sola página web para enseñarla.
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// Hace de proceso principal: mismas respuestas que el programa en modo ejemplo.
function fakePanel(demo, version) {
  const data = demo();
  const listeners = [];
  const settings = { name: '', autostart: true, mail: { type: 'none', user: '', host: '', port: 993, web: '' }, calendar: { type: 'none' } };
  const state = async () => ({ demo: true, ...data, mails: [...data.mails], calendars: [], errors: {}, connected: { mail: true, calendar: true, tasks: true }, canAdd: true, updatedAt: new Date().toISOString(), settings, version, newVersion: null });
  const push = async () => { const s = await state(); listeners.forEach((fn) => fn(s)); };
  const clean = (v) => String(v || '').trim();
  window.panel = {
    state, refresh: push, onState: (fn) => listeners.push(fn),
    openMail() {}, openItem() {}, appPassword() {}, update() {},
    async save(input) {
      settings.name = clean(input.name); settings.autostart = input.autostart;
      await push();
      return input.mail.type === 'none' && input.calendar.type === 'none' ? { errors: {} } : { error: 'En esta demo no se conecta ninguna cuenta. Eso se hace en el programa instalado.' };
    },
    async add(input) {
      if (!clean(input.title)) return { error: 'Escribe qué hay que apuntar.' };
      const id = `n${Date.now()}`;
      if (input.kind === 'task') data.tasks.push({ id, title: clean(input.title), worker: clean(input.worker), client: clean(input.client), due: new Date(`${input.date}T00:00`).toISOString(), canComplete: true });
      else {
        const start = new Date(`${input.date}T${input.time}`);
        data.events.push({ id, title: clean(input.title), location: clean(input.location), allDay: false, start: start.toISOString(), end: new Date(+start + input.minutes * 60000).toISOString() });
        data.events.sort((a, b) => a.start.localeCompare(b.start));
      }
      await push();
      return { message: 'Apuntado solo en esta demo. Con tu cuenta conectada irá a Google Calendar.' };
    },
    async complete(id) { data.tasks = data.tasks.filter((t) => t.id !== id); await push(); return { message: 'Tarea hecha.' }; },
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
<meta name="claude:search" content="Demo interactiva de un panel de oficina para Windows, con datos de ejemplo. Muestra citas, correos sin leer, tareas por trabajador y clientes con pendientes. Se pueden añadir citas y tareas, marcar tareas como hechas, buscar y ver los ajustes. Barra lateral oscura y tarjetas blancas.">
<style>
${read('src/ui/style.css')}${narrow}
</style>
</head>
<body>${body}<script>
(${fakePanel})((() => {
const module = {};
${read('src/sources/demo.js')}
return module.exports.demo;
})(), ${JSON.stringify(version)});
</script>
<script>
{
${read('src/ui/app.js')}
}
</script>
</body>
</html>
`;
fs.mkdirSync(path.join(__dirname, '..', 'dist-demo'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '..', 'dist-demo', 'index.html'), html);
