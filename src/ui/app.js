const $ = (s) => document.querySelector(s);
const view = $('#view');
let state = null;
let current = 'hoy';
let search = '', worker = '';

// Todo texto de correos o citas entra como texto, nunca como HTML.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

// ---------- Fechas ----------
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const dayDiff = (d) => Math.round((startOfDay(d) - startOfDay(new Date())) / 86400000);
const hour = (d) => new Date(d).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const cap = (s) => s[0].toUpperCase() + s.slice(1);
function dayName(d) {
  const n = dayDiff(d);
  if (n === 0) return 'Hoy';
  if (n === 1) return 'Mañana';
  return cap(new Date(d).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }));
}
function mailTime(d) {
  const n = dayDiff(d);
  return n === 0 ? hour(d) : n === -1 ? 'Ayer' : new Date(d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}
function due(d) {
  if (!d) return el('span', {}, 'Sin fecha');
  const n = dayDiff(d);
  if (n < 0) return el('span', { className: 'late' }, n === -1 ? 'Atrasada desde ayer' : `Atrasada ${-n} días`);
  if (n === 0) return el('span', { className: 'due-today' }, 'Para hoy');
  return el('span', {}, n === 1 ? 'Para mañana' : `Para el ${new Date(d).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })}`);
}
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const isLate = (t) => t.due && dayDiff(t.due) < 0;
const byDue = (a, b) => (a.due || '9').localeCompare(b.due || '9');
const byName = (a, b) => a.localeCompare(b, 'es');

// ---------- Abrir y avisar ----------
let toastTimer;
function toast(text, bad = false) {
  const t = $('#toast');
  t.textContent = text; t.className = bad ? 'bad' : '';
  t.hidePopover(); t.showPopover(); // vuelve a ponerse encima de todo
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidePopover(), 6000);
}
function openMail(m) {
  if (state.demo) return toast('Es un correo de ejemplo. Con tu cuenta conectada se abrirá en Gmail.');
  if (state.settings.mail.type !== 'outlook' && !m.url) return toast('Falta la página de tu correo. Ponla en Ajustes.', true);
  panelApi.openMail(m.id);
}
function openItem(e) {
  if (state.demo) return toast('Es un ejemplo. Con tu cuenta conectada se abrirá en Google Calendar.');
  panelApi.openItem(e.id);
}

// ---------- Piezas ----------
/** Fila de una lista; si se puede abrir, toda ella es un botón. */
function item(opens, title, onclick, props, ...body) {
  return opens ? el('li', { className: 'opens' }, el('button', { title, onclick, ...props }, body)) : el('li', props, body);
}
function card(title, note, error, ...body) {
  return el('section', { className: 'panel' },
    el('div', { className: 'head' }, el('h2', {}, title), note && el('span', {}, note)),
    error && el('p', { className: 'error' }, error), body);
}
const empty = (text) => el('p', { className: 'empty' }, text);
const connect = (text) => [empty(text), el('button', { className: 'link', onclick: () => go('ajustes') }, 'Conectar en Ajustes')];

function eventsPanel() {
  const upcoming = state.events.filter((e) => new Date(e.end) >= startOfDay(new Date()));
  // Una cita que empezó otro día y sigue en curso se enseña hoy.
  const shownDay = (e) => startOfDay(new Date(Math.max(new Date(e.start), startOfDay(new Date())))).getTime();
  const groups = new Map([[startOfDay(new Date()).getTime(), []]]);
  for (const e of upcoming) { const k = shownDay(e); groups.set(k, [...(groups.get(k) || []), e]); }
  const days = [...groups].sort((a, b) => a[0] - b[0]);
  const list = (events) => el('ul', {}, events.map((e) => item(e.url || state.demo, 'Abrir en Google Calendar', () => openItem(e), { className: `row ${!e.allDay && new Date(e.end) < new Date() ? 'past' : ''}` },
    el('span', { className: 'time' }, e.allDay || dayDiff(e.start) < 0 && dayDiff(shownDay(e)) === 0 ? 'Día' : hour(e.start)),
    el('div', {}, el('div', {}, e.title), e.location && el('div', { className: 'sub' }, e.location)))));
  const body = state.connected.calendar
    ? days.map(([k, evs]) => [el('h3', {}, dayName(k)), evs.length ? list(evs) : empty('No hay citas.')])
    : connect('El calendario no está conectado.');
  return card('Citas', 'Próximos 14 días', state.errors.calendar, body.flat());
}

function mailsPanel() {
  const items = state.mails.slice(0, 8).map((m) => {
    const row = item(true, 'Abrir el correo', () => openMail(m), {},
      el('div', { className: 'top' }, el('strong', {}, m.from), el('span', {}, mailTime(m.date))),
      el('div', {}, m.subject));
    const client = state.office?.clients.find((c) => c.name === m.from)?.name || '';
    if (state.canAdd) row.append(el('button', { className: 'aside', title: 'Crear una tarea con este correo', 'aria-label': `Crear una tarea: ${m.subject}`, onclick: () => addDialog('task', { title: m.subject, client }) }, 'Crear tarea'));
    return row;
  });
  const body = !state.connected.mail ? connect('El correo no está conectado.')
    : items.length ? [el('ul', {}, items), state.mails.length > 8 && el('p', { className: 'sub' }, `Y ${state.mails.length - 8} más en tu correo.`)]
      : state.errors.mail ? [] : [empty('No hay correos sin leer.')];
  const box = card('Correos sin leer', state.connected.mail && String(state.mails.length), state.errors.mail, body);
  box.id = 'mails';
  return box;
}

function clients() {
  const map = new Map();
  for (const t of state.tasks) if (t.client) map.set(t.client, [...(map.get(t.client) || []), t]);
  return [...map].map(([name, tasks]) => ({ name, tasks: tasks.sort(byDue) })).sort((a, b) => byDue(a.tasks[0], b.tasks[0]));
}
async function complete(task, box) {
  box.disabled = true;
  const res = await panelApi.complete(task.id);
  toast(res.error || res.message, !!res.error);
  if (res.error && box.isConnected) { box.checked = false; box.disabled = false; }
  render();
}
const noPending = () => empty(state.canAdd && !state.demo ? state.settings.mn ? 'No hay tareas pendientes.' : 'No hay tareas apuntadas. Las de MN Program se añaden en Ajustes.' : 'No hay tareas pendientes.');
const noTasks = () => empty('MN Program todavía no está conectado.');

function clientsPanel() {
  const all = clients();
  const body = !state.connected.tasks ? [noTasks()] : all.length
    ? [el('ul', {}, all.slice(0, 6).map((c) => el('li', {}, el('div', {}, c.name),
      el('div', { className: 'sub' }, count(c.tasks.length, 'pendiente', 'pendientes'), '. ', due(c.tasks[0].due))))),
    el('button', { className: 'more', onclick: () => go('clientes') }, 'Ver todos los clientes')]
    : [empty('Ningún cliente tiene nada pendiente.')];
  return card('Clientes con pendientes', state.connected.tasks && String(all.length), null, body);
}

const workerOf = (t) => t.worker || 'Sin asignar';
function workerNames() {
  return [...new Set(state.tasks.map(workerOf))].sort((a, b) => isMe(b) - isMe(a) || byName(a, b));
}
function taskList(tasks, second) {
  return el('ul', {}, tasks.sort(byDue).map((t) => el('li', { className: t.canComplete ? 'task' : '' },
    t.canComplete && el('input', { type: 'checkbox', title: 'Marcar como hecha', 'aria-label': `Marcar como hecha: ${t.title}`, onchange: (e) => complete(t, e.target) }),
    el('div', {},
      t.url || state.demo ? el('button', { className: 'open', title: state.office ? 'Ver la tarea' : 'Abrir en Google Calendar', onclick: () => (state.office ? taskDialog(t) : openItem(t)) }, t.title) : el('div', {}, t.title),
      el('div', { className: 'sub' }, second(t) && `${second(t)}. `, due(t.due), t.source && `. De ${t.source}`)))));
}
function workerColumns(tasks) {
  return el('div', { className: 'cols' }, workerNames().map((w) => [w, tasks.filter((t) => workerOf(t) === w)])
    .filter(([, list]) => list.length)
    .map(([w, list]) => {
      const late = list.filter(isLate).length;
      return card(w, late ? count(late, 'atrasada', 'atrasadas') : String(list.length), null, taskList(list, (t) => t.client));
    }));
}

const heading = (text, kind) => el('div', { className: 'title' }, el('h1', {}, text),
  state.canAdd && el('button', { className: 'primary', onclick: () => addDialog(kind) }, 'Añadir cita o tarea'));

function addDialog(kind, preset = {}) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const field = (label, name, props = {}) => el('label', {}, label, el('input', { name, autocomplete: 'off', ...props }));
  const options = (id, values) => el('datalist', { id }, [...new Set(values)].filter(Boolean).sort(byName).map((value) => el('option', { value })));
  const radio = (value, text) => el('label', { className: 'check' }, el('input', { type: 'radio', name: 'kind', value, checked: value === kind, onchange: sync }), text);
  const status = el('p', { role: 'status', className: 'error' });
  const save = el('button', { className: 'primary' }, 'Apuntar');
  const forEvent = [
    el('div', { className: 'pair' }, field('Hora', 'time', { type: 'time', value: `${pad(Math.min(now.getHours() + 1, 23))}:00` }),
      el('label', {}, 'Duración', el('select', { name: 'minutes' }, [[15, '15 minutos'], [30, '30 minutos'], [60, '1 hora'], [90, '1 hora y media'], [120, '2 horas'], [240, '4 horas']].map(([v, t]) => el('option', { value: v, selected: v === 60 }, t))))),
    field('Lugar (opcional)', 'location'),
  ];
  const forTask = [field('Trabajador (opcional)', 'worker', { list: 'workers' }), field('Cliente (opcional)', 'client', { list: 'clients', value: preset.client || '' }),
    preset.caseId && el('input', { type: 'hidden', name: 'caseId', value: preset.caseId })].filter(Boolean);
  const form = el('form', {
    async onsubmit(e) {
      e.preventDefault();
      save.disabled = true; status.textContent = '';
      const res = await panelApi.add(Object.fromEntries(new FormData(form)));
      save.disabled = false;
      if (res.error) { status.textContent = res.error; return; }
      dialog.close(); toast(res.message);
    },
  },
  el('h2', {}, 'Añadir al calendario'),
  el('div', { className: 'kinds', role: 'radiogroup', 'aria-label': 'Qué quieres apuntar' }, radio('event', 'Cita'), radio('task', 'Tarea')),
  field('Qué hay que apuntar', 'title', { required: true, maxLength: 300, value: preset.title || '' }),
  field('Día', 'date', { type: 'date', value: preset.date || today, required: true }),
  forEvent, forTask,
  state.calendars.length > 1 && el('label', {}, 'Calendario', el('select', { name: 'calendar' }, state.calendars.map((c) => el('option', { value: c.href }, c.name)))),
  options('workers', state.office?.workers || state.tasks.map((t) => t.worker)), options('clients', state.office?.clients.map((c) => c.name) || state.tasks.map((t) => t.client)),
  status,
  el('div', { className: 'actions' }, save, el('button', { type: 'button', className: 'plain', onclick: () => dialog.close() }, 'Cancelar')));
  const dialog = el('dialog', { onclose: () => dialog.remove() }, form);
  function sync() {
    const task = form.elements.kind.value === 'task';
    for (const n of forEvent) n.hidden = task;
    for (const n of forTask) n.hidden = !task;
    form.elements.time.required = !task;
  }
  sync();
  document.body.append(dialog);
  dialog.showModal();
  form.elements.title.focus();
}

// ---------- Saludo ----------
let viewAs = ''; // en la oficina de ejemplo se puede mirar como cada trabajador
const fold = (v) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
/** "Luis" también es "Luis García", que es como puede venir de MN Program. */
function isMe(name) {
  const mine = fold(state.office ? viewAs || state.settings.name || state.office.workers[0] : state.settings.name);
  return !!mine && (fold(name) === mine || fold(name).startsWith(`${mine} `));
}
function hello() {
  const name = state.office ? me() : state.settings.name;
  const meetings = state.events.filter((e) => dayDiff(e.start) <= 0 && new Date(e.end) > new Date());
  const mine = state.tasks.filter((t) => isMe(workerOf(t)));
  const tasks = mine.length ? mine : state.office ? [] : state.tasks; // sin tareas a su nombre, las de la oficina
  const late = tasks.filter(isLate).length, today = tasks.filter((t) => t.due && dayDiff(t.due) === 0).length;
  const block = (number, label, detail, onclick) => el('button', { onclick }, el('strong', {}, String(number)), el('span', {}, label), el('small', {}, detail));
  const next = meetings.find((e) => !e.allDay && new Date(e.start) > new Date()) || meetings[0];
  const date = cap(new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }));
  return el('section', { className: 'hello' },
    el('div', { className: 'title' }, el('div', {}, el('h1', {}, name ? `Hola, ${name}` : 'Hola'), el('p', {}, `${date}. Esto es lo que tienes pendiente:`)),
      state.office && el('label', { className: 'as' }, 'Ver como', el('select', { onchange: (e) => { viewAs = e.target.value; render(); } }, state.office.workers.map((w) => el('option', { value: w, selected: w === name }, w)))),
      state.canAdd && el('button', { className: 'primary', onclick: () => addDialog('event') }, 'Añadir cita o tarea')),
    !name && nameForm(),
    el('div', { className: 'blocks' },
      state.connected.mail && block(state.mails.length, state.mails.length === 1 ? 'correo sin leer' : 'correos sin leer', state.mails[0] ? `Último: ${state.mails[0].from}` : 'Todo leído', () => $('#mails').scrollIntoView({ behavior: 'smooth', block: 'center' })),
      state.connected.tasks && block(tasks.length, `${tasks.length === 1 ? 'tarea pendiente' : 'tareas pendientes'}${mine.length || state.office ? '' : ' en la oficina'}`,
        [late && count(late, 'atrasada', 'atrasadas'), today && `${today} para hoy`].filter(Boolean).join(', ') || 'Nada urgente', () => { worker = mine.length ? workerOf(mine[0]) : ''; search = ''; go('tareas'); }),
      state.connected.calendar && block(meetings.length, meetings.length === 1 ? 'cita por delante hoy' : 'citas por delante hoy', next ? `${next.allDay ? '' : `${hour(next.start)} `}${next.title}` : 'Nada más por hoy', () => { weekOffset = 0; go('agenda'); })));
}
function nameForm() {
  const field = el('input', { id: 'my-name', placeholder: '¿Cómo te llamas?', 'aria-label': '¿Cómo te llamas?', maxLength: 60, required: true });
  return el('form', { className: 'ask', onsubmit: (e) => { e.preventDefault(); field.blur(); panelApi.setName(field.value); } }, field, el('button', { className: 'primary' }, 'Guardar'),
    el('span', {}, 'Escríbelo como sale en las tareas, para contar las tuyas.'));
}

// ---------- Pantallas ----------
const views = {
  hoy() {
    return [
      hello(),
      el('div', { className: 'cols' }, eventsPanel(), mailsPanel(), state.office ? attentionPanel() : clientsPanel()),
      el('h2', { className: 'section' }, 'Tareas por trabajador'),
      state.errors.tasks && el('p', { className: 'error' }, state.errors.tasks),
      state.errors.mn && el('p', { className: 'error' }, state.errors.mn),
      !state.connected.tasks ? noTasks() : state.tasks.length ? workerColumns(state.tasks) : noPending(),
    ];
  },
  tareas() {
    const results = el('div');
    const draw = () => {
      const q = search.toLowerCase();
      const found = state.tasks.filter((t) => (!worker || workerOf(t) === worker) && `${t.title} ${t.client}`.toLowerCase().includes(q));
      results.replaceChildren(found.length ? workerColumns(found) : state.tasks.length ? empty('Ninguna tarea coincide con la búsqueda.') : noPending());
    };
    const names = workerNames();
    if (!names.includes(worker)) worker = '';
    draw();
    return [
      heading('Tareas', 'task'),
      el('p', { className: 'lead' }, state.connected.tasks ? `${count(state.tasks.length, 'pendiente', 'pendientes')}, ${count(state.tasks.filter(isLate).length, 'atrasada', 'atrasadas')}.${state.mnUpdated ? ` Las de MN Program son del listado del ${day(state.mnUpdated)} a las ${hour(state.mnUpdated)}.` : ''}` : ''),
      state.errors.mn && el('p', { className: 'error' }, state.errors.mn),
      !state.connected.tasks ? noTasks() : el('div', {},
        el('div', { className: 'tools' },
          el('input', { type: 'search', id: 'search', placeholder: 'Buscar tarea o cliente', 'aria-label': 'Buscar tarea o cliente', value: search, oninput: (e) => { search = e.target.value; draw(); } }),
          el('select', { 'aria-label': 'Trabajador', onchange: (e) => { worker = e.target.value; draw(); } },
            el('option', { value: '' }, 'Todos los trabajadores'), names.map((n) => el('option', { value: n, selected: n === worker }, n)))),
        results),
    ];
  },
  clientes() {
    const all = clients();
    return [
      el('h1', {}, 'Clientes'),
      el('p', { className: 'lead' }, state.connected.tasks ? `${count(all.length, 'cliente', 'clientes')} con algo pendiente, primero lo más urgente.` : ''),
      !state.connected.tasks ? noTasks() : el('div', { className: 'cols' }, all.map((c) =>
        card(c.name, count(c.tasks.length, 'pendiente', 'pendientes'), null, taskList(c.tasks, workerOf)))),
    ];
  },
  agenda() { return officeViews.agenda(); },
  ajustes() { return settingsForm(); },
};

function mnSettings() {
  const box = el('fieldset');
  const say = (res) => { if (res.error || res.message) toast(res.error || res.message, !!res.error); };
  const act = (text, fn) => el('button', { type: 'button', className: 'small', onclick: fn }, text);
  const choose = async () => {
    const res = await panelApi.chooseMn();
    if (res.error) return say(res);
    if (res.canceled) return;
    const pick = (label, field, optional) => el('label', {}, label, el('select', { 'data-field': field }, optional && el('option', { value: '' }, 'No sale en el listado'),
      !optional && !res.map[field] && el('option', { value: '' }, 'Elige una columna'), res.headers.map((h) => el('option', { value: h, selected: h === res.map[field] }, h))));
    draw(el('p', {}, `Comprueba qué columna de ${res.name} es cada cosa:`),
      pick('Qué hay que hacer', 'title'), pick('Cliente', 'client', true), pick('Trabajador', 'worker', true), pick('Fecha', 'due', true), pick('Estado', 'status', true),
      el('div', { className: 'actions' }, act('Traer las tareas', async () => {
        const map = Object.fromEntries([...box.querySelectorAll('[data-field]')].map((s) => [s.dataset.field, s.value]));
        const done = await panelApi.linkMn(map);
        say(done);
        if (!done.error) start(res.name);
      })));
  };
  const draw = (...body) => box.replaceChildren(el('legend', {}, 'Tareas de MN Program'), ...body);
  function start(name) {
    draw(el('p', { className: 'hint' }, name ? `Las tareas salen del archivo ${name}. Para ponerlas al día, vuelve a exportar el listado desde MN con el mismo nombre y en la misma carpeta.` : 'Exporta desde MN Program el listado de tareas a Excel o CSV y elígelo aquí. El panel vuelve a leerlo cada 3 minutos.'),
      el('p', { className: 'hint' }, 'Es una copia: lo que cambies en MN no llega hasta que exportes otra vez, y estas tareas se completan en MN.'),
      el('div', { className: 'actions' }, act(name ? 'Elegir otro archivo' : 'Elegir el archivo', choose), name && act('Quitar', async () => { say(await panelApi.unlinkMn()); start(''); })));
  }
  start(state.settings.mn);
  return box;
}

function settingsForm() {
  const s = state.settings;
  const field = (label, name, props = {}) => el('label', {}, label, el('input', { name, autocomplete: 'off', spellcheck: false, ...props }));
  const select = (label, name, value, options) => el('label', {}, label,
    el('select', { name, onchange: sync }, options.map(([v, t]) => el('option', { value: v, selected: v === value }, t))));
  const only = (kinds, ...c) => el('div', { 'data-kinds': kinds, className: 'group' }, c);
  const status = el('p', { role: 'status' });
  const submit = el('button', { className: 'primary' }, 'Guardar');
  const secret = s.mail.hasSecret ? 'Guardada. Escribe solo para cambiarla' : '';

  const form = el('form', {
    async onsubmit(e) {
      e.preventDefault();
      const f = form.elements;
      submit.disabled = true; status.className = ''; status.textContent = 'Guardando y probando la conexión…';
      const input = {
        name: f.name.value, autostart: f.autostart.checked,
        mail: { type: f.mailType.value, user: f.user.value, password: f.password.value, host: f.host.value, port: f.port.value, web: f.web.value },
        calendar: { type: f.calType.value, url: f.url.value },
      };
      const res = await panelApi.save(input);
      submit.disabled = false;
      const problems = res.error ? [res.error] : [...new Set(Object.values(res.errors))];
      status.className = problems.length ? 'error' : '';
      status.textContent = problems.length ? problems.join(' ') : 'Guardado.';
      if (!problems.length) { f.password.value = ''; f.url.value = ''; }
    },
  },
  el('fieldset', {}, el('legend', {}, 'Este ordenador'),
    field('Nombre de quien lo usa', 'name', { value: s.name }),
    el('p', { className: 'hint' }, 'Si coincide con el nombre de un trabajador, sus tareas salen las primeras.'),
    el('label', { className: 'check' }, el('input', { type: 'checkbox', name: 'autostart', checked: s.autostart }), 'Abrir el panel al encender el ordenador')),
  el('fieldset', {}, el('legend', {}, 'Correo'),
    select('¿Dónde está el correo?', 'mailType', s.mail.type, [['none', 'Sin conectar'], ['gmail', 'Gmail'], ['outlook', 'Outlook clásico instalado en este ordenador'], ['imap', 'Otro correo (IMAP)']]),
    only('mail:outlook', el('p', { className: 'hint' }, 'No hace falta contraseña. El Outlook nuevo no permite esta conexión.')),
    only('mail:gmail mail:imap', field('Dirección de correo', 'user', { value: s.mail.user }), field('Contraseña', 'password', { type: 'password', placeholder: secret })),
    only('mail:gmail', el('p', { className: 'hint' }, 'No vale la contraseña normal: Google pide una contraseña de aplicación, y necesita la verificación en dos pasos.'),
      el('div', {}, el('button', { type: 'button', className: 'link', onclick: () => panelApi.appPassword() }, 'Crear la contraseña en Google'))),
    only('mail:imap', field('Servidor de correo entrante', 'host', { value: s.mail.host, placeholder: 'imap.ejemplo.com' }), field('Puerto', 'port', { value: s.mail.port, inputMode: 'numeric' }), field('Página para abrir el correo (opcional)', 'web', { value: s.mail.web, placeholder: 'https://' }))),
  el('fieldset', {}, el('legend', {}, 'Calendario'),
    select('¿Dónde está el calendario?', 'calType', s.calendar.type, [['none', 'Sin conectar'], ['google', 'Google Calendar, con la misma cuenta de Gmail'], ['outlook', 'Outlook clásico instalado en este ordenador'], ['ics', 'Otro calendario, con enlace privado']]),
    only('cal:google', el('p', { className: 'hint' }, 'Usa la dirección y la contraseña de aplicación de arriba. Lo que apuntes aquí aparece en Google Calendar, y al revés.')),
    only('cal:ics', field('Enlace privado del calendario', 'url', { type: 'password', placeholder: s.calendar.hasSecret ? 'Guardado. Escribe solo para cambiarlo' : 'https://' }),
      el('p', { className: 'hint' }, 'En Google Calendar: Configuración, elige el calendario, "Dirección secreta en formato iCal".'))),
  mnSettings(),
  el('div', { className: 'actions' }, submit, status),
  el('p', { className: 'hint' }, `Versión ${state.version}. Las versiones nuevas se instalan solas.`));

  // Con Gmail lo normal es querer también su calendario.
  form.elements.mailType.addEventListener('change', (e) => {
    if (e.target.value === 'gmail' && form.elements.calType.value === 'none') { form.elements.calType.value = 'google'; sync(); }
  });
  function sync() {
    const active = [`mail:${form.elements.mailType.value}`, `cal:${form.elements.calType.value}`];
    for (const g of form.querySelectorAll('[data-kinds]')) g.hidden = !g.dataset.kinds.split(' ').some((k) => active.includes(k));
  }
  sync();
  return [el('h1', {}, 'Ajustes'), el('p', { className: 'lead' }, 'Las contraseñas se guardan cifradas en este ordenador. El panel solo escribe en tu calendario cuando añades algo o marcas una tarea como hecha.'), form];
}

// ---------- Dibujo ----------
function go(name) { current = name; render(); $('main').scrollTop = 0; }
const PARENT = { cliente: 'clientes', expediente: 'expedientes' };
function render() {
  for (const b of document.querySelectorAll('nav [data-view]')) b.toggleAttribute('aria-current', b.dataset.view === (PARENT[current] || current));
  for (const b of document.querySelectorAll('[data-office], #find, #clock')) b.hidden = !state?.office;
  $('[data-agenda]').hidden = !state?.office && !state?.connected?.calendar;
  const ready = !!state?.updatedAt;
  $('#demo').hidden = !ready || !state.demo;
  $('#update').hidden = !state?.newVersion;
  $('#updated').textContent = ready ? `Actualizado a las ${hour(state.updatedAt)}` : 'Cargando…';
  if (!ready) return view.replaceChildren(empty('Cargando tus datos…'));
  $('#n-tareas').textContent = state.tasks.length || '';
  $('#n-clientes').textContent = clients().length || '';
  if (state.office) $('#clock').replaceChildren(...clockBox());
  else if (!views[current]) current = 'hoy';
  const draw = (state.office && officeViews[current]) || views[current];
  view.replaceChildren(...draw().filter(Boolean));
}
function update(next) {
  state = next;
  // No se redibuja lo que la persona está escribiendo.
  const typing = current === 'ajustes' && view.querySelector('form') || ['search', 'my-name'].includes(document.activeElement?.id);
  if (!typing) return render();
  $('#demo').hidden = !state.demo;
  $('#update').hidden = !state.newVersion;
  $('#updated').textContent = `Actualizado a las ${hour(state.updatedAt)}`;
}

const panelApi = window.panel;
document.addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) { $('#find').value = ''; go(b.dataset.view); } });
$('#update-now').addEventListener('click', (e) => { e.target.disabled = true; e.target.textContent = 'Actualizando…'; panelApi.update(); });
$('#refresh').addEventListener('click', async (e) => {
  e.target.disabled = true; e.target.textContent = 'Actualizando…';
  try { await panelApi.refresh(); } finally { e.target.disabled = false; e.target.textContent = 'Actualizar'; }
});
$('#find').addEventListener('input', (e) => { if (e.target.value.trim()) go('buscar'); else if (current === 'buscar') go('hoy'); });
panelApi.onState(update);
panelApi.state().then(update);
setInterval(() => { if (state?.updatedAt && ['hoy', 'equipo'].includes(current)) render(); }, 60000);
