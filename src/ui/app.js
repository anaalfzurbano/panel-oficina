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
    el('div', {}, el('div', {}, e.title), (e.client || e.location) && el('div', { className: 'sub' }, [e.client, e.location].filter(Boolean).join(', '))))));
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
    const client = m.client ?? (state.office.clients.find((c) => c.name === m.from)?.name || '');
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

const workerOf = (t) => t.worker || 'Sin asignar';
const noTasks = () => el('div', {}, connect('Las tareas salen de Google Calendar. También se puede añadir el listado de MN Program.'));
const noPending = () => empty(state.demo ? 'No hay tareas pendientes.' : 'No hay tareas pendientes. Pulsa "Añadir cita o tarea" para apuntar la primera.');
/** Fallos de los listados de MN y aviso de los que se han quedado viejos. */
function mnErrors() {
  return Object.entries(MN_LISTS).flatMap(([kind, [name]]) => {
    if (state.errors[`mn-${kind}`]) return el('p', { className: 'error' }, state.errors[`mn-${kind}`]);
    const age = state.mn?.[kind] ? -dayDiff(state.mn[kind].updated) : 0;
    return age >= 7 ? el('p', { className: 'sub note' }, `El listado de ${name.toLowerCase()} de MN Program tiene ${age} días. Expórtalo otra vez para ponerlo al día.`) : [];
  });
}
/** Todas las tareas repartidas por persona; primero las de quien usa este ordenador. */
function workerColumns(tasks) {
  const names = [...new Set(tasks.map(workerOf))].sort((a, b) => isMe(b) - isMe(a) || byName(a, b));
  return el('div', { className: 'cols' }, names.map((w) => {
    const list = tasks.filter((t) => workerOf(t) === w), late = list.filter(isLate).length;
    return card(w, late ? count(late, 'atrasada', 'atrasadas') : String(list.length), null, officeTasks(list, (t) => t.client && link(t.client, () => openClient(t.client))));
  }));
}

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
  const forTask = [field('Trabajador (opcional)', 'worker', { list: 'workers' }),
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
  field('Cliente (opcional)', 'client', { list: 'clients', value: preset.client || '' }),
  forEvent, forTask,
  state.calendars.length > 1 && el('label', {}, 'Calendario', el('select', { name: 'calendar' }, state.calendars.map((c) => el('option', { value: c.href }, c.name)))),
  options('workers', state.office.workers), options('clients', state.office.clients.map((c) => c.name)),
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
  const mine = fold(state.demo ? viewAs || state.settings.name || state.office.workers[0] : state.settings.name);
  return !!mine && (fold(name) === mine || fold(name).startsWith(`${mine} `));
}
function hello() {
  const name = state.demo ? me() : state.settings.name;
  const meetings = state.events.filter((e) => dayDiff(e.start) <= 0 && new Date(e.end) > new Date());
  const mine = state.tasks.filter((t) => isMe(workerOf(t)));
  const tasks = mine.length ? mine : state.demo ? [] : state.tasks; // sin tareas a su nombre, las de la oficina
  const late = tasks.filter(isLate).length, today = tasks.filter((t) => t.due && dayDiff(t.due) === 0).length;
  const block = (number, label, detail, onclick) => el('button', { onclick }, el('strong', {}, String(number)), el('span', {}, label), el('small', {}, detail));
  const next = meetings.find((e) => !e.allDay && new Date(e.start) > new Date()) || meetings[0];
  const date = cap(new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }));
  return el('section', { className: 'hello' },
    el('div', { className: 'title' }, el('div', {}, el('h1', {}, name ? `Hola, ${name}` : 'Hola'), el('p', {}, `${date}. Esto es lo que tienes pendiente:`)),
      state.demo && el('label', { className: 'as' }, 'Ver como', el('select', { onchange: (e) => { viewAs = e.target.value; render(); } }, state.office.workers.map((w) => el('option', { value: w, selected: w === name }, w)))),
      state.canAdd && el('button', { className: 'primary', onclick: () => addDialog('event') }, 'Añadir cita o tarea')),
    !name && nameForm(),
    el('div', { className: 'blocks' },
      state.connected.mail && block(state.mails.length, state.mails.length === 1 ? 'correo sin leer' : 'correos sin leer', state.mails[0] ? `Último: ${state.mails[0].from}` : 'Todo leído', () => $('#mails').scrollIntoView({ behavior: 'smooth', block: 'center' })),
      state.connected.tasks && block(tasks.length, `${tasks.length === 1 ? 'tarea pendiente' : 'tareas pendientes'}${mine.length || state.demo ? '' : ' en la oficina'}`,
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
      el('div', { className: 'cols' }, eventsPanel(), mailsPanel(), attentionPanel()),
      el('h2', { className: 'section' }, 'Tareas por trabajador'),
      mnErrors(),
      !state.connected.tasks ? noTasks() : state.tasks.length ? workerColumns(state.tasks) : noPending(),
    ];
  },
  tareas: () => officeViews.tareas(), agenda: () => officeViews.agenda(), clientes: () => officeViews.clientes(),
  ajustes() { return settingsForm(); },
};

const MN_LISTS = {
  tasks: ['Tareas', { title: 'Qué hay que hacer', client: 'Cliente', worker: 'Trabajador', due: 'Fecha', status: 'Estado' }],
  clients: ['Clientes', { name: 'Nombre del cliente', phone: 'Teléfono', email: 'Correo', contact: 'Persona de contacto', address: 'Dirección' }],
  cases: ['Expedientes', { title: 'De qué trata', code: 'Número', client: 'Cliente', owner: 'Responsable', phase: 'Fase o estado', deadline: 'Fecha límite' }],
  invoices: ['Facturas', { id: 'Número', client: 'Cliente', concept: 'Concepto', amount: 'Importe', due: 'Vencimiento', status: 'Cobrada o estado' }],
};
function mnSettings() {
  const rows = Object.entries(MN_LISTS).map(([kind, [name, fields]]) => {
    const box = el('div', { className: 'mn' });
    const say = (res) => { if (res.error || res.message) toast(res.error || res.message, !!res.error); };
    const act = (text, label, fn) => el('button', { type: 'button', className: 'small', 'aria-label': label, onclick: fn }, text);
    const choose = async () => {
      const res = await panelApi.chooseMn(kind);
      if (res.error) return say(res);
      if (res.canceled) return;
      box.replaceChildren(el('strong', {}, name), el('p', { className: 'hint' }, `Comprueba qué columna de ${res.name} es cada cosa.`),
        ...Object.entries(fields).map(([field, label], i) => el('label', {}, label, el('select', { 'data-field': field },
          el('option', { value: '' }, i ? 'No sale en el listado' : 'Elige una columna'), res.headers.map((h) => el('option', { value: h, selected: h === res.map[field] }, h))))),
        el('div', { className: 'actions' }, act('Usar este listado', `Usar el listado de ${name.toLowerCase()}`, async () => {
          const map = Object.fromEntries([...box.querySelectorAll('[data-field]')].map((s) => [s.dataset.field, s.value]));
          const done = await panelApi.linkMn(kind, map);
          say(done);
          if (!done.error) show();
        }), act('Cancelar', 'Cancelar', show)));
    };
    function show() {
      const file = state.settings.mn[kind];
      box.replaceChildren(el('div', { className: 'line' }, el('div', {}, el('strong', {}, name), el('div', { className: 'sub' }, file || 'Sin elegir')),
        el('div', { className: 'actions' }, act(file ? 'Cambiar' : 'Elegir archivo', `${file ? 'Cambiar' : 'Elegir'} el listado de ${name.toLowerCase()}`, choose),
          file && act('Quitar', `Quitar el listado de ${name.toLowerCase()}`, async () => { say(await panelApi.unlinkMn(kind)); show(); }))));
    }
    show();
    return box;
  });
  return el('fieldset', {}, el('legend', {}, 'Listados de MN Program'),
    el('p', { className: 'hint' }, 'Exporta cada listado desde MN Program a Excel o CSV y elígelo aquí. Para ponerlo al día, expórtalo otra vez con el mismo nombre y en la misma carpeta: el panel lo vuelve a leer cada 3 minutos.'),
    el('p', { className: 'hint' }, 'Son copias de solo lectura. Nada de lo que hagas en el panel cambia MN Program.'), rows);
}

/** Qué está conectado y cómo va cada cosa. */
function connections() {
  const row = (name, on, error, detail) => el('li', { className: 'line' }, el('strong', {}, name),
    el('span', { className: error ? 'late' : on ? 'ok' : 'sub' }, error || (on ? detail : 'Sin conectar')));
  const mn = Object.entries(MN_LISTS).map(([kind, [name]]) => {
    const list = state.mn?.[kind];
    return row(`MN Program: ${name.toLowerCase()}`, !!list, state.errors[`mn-${kind}`], list && `${count(list.count, 'fila', 'filas')}, exportado el ${day(list.updated)}`);
  });
  return el('section', { className: 'panel links' }, el('h2', {}, 'Conexiones'), el('ul', {},
    row('Correo', state.connected.mail, state.errors.mail, `Conectado, ${count(state.mails.length, 'correo sin leer', 'correos sin leer')}`),
    row('Calendario y tareas', state.connected.calendar, state.errors.calendar, `Conectado${state.calendars.length ? `, ${count(state.calendars.length, 'calendario', 'calendarios')}` : ''}`), mn));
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
  return [el('h1', {}, 'Ajustes'), el('p', { className: 'lead' }, 'Las contraseñas se guardan cifradas en este ordenador. El panel solo escribe en tu calendario cuando añades o cambias algo.'), !state.demo && connections(), form];
}

// ---------- Dibujo ----------
function go(name) { current = name; render(); $('main').scrollTop = 0; }
const PARENT = { cliente: 'clientes', expediente: 'expedientes' };
/** Pantallas que solo salen cuando hay algo que enseñar en ellas. */
function isShown(name) {
  if (name === 'agenda') return state.connected.calendar;
  if (name === 'equipo') return state.demo;
  if (name === 'expedientes') return state.demo || !!state.mn.cases;
  if (name === 'cobros') return state.demo || !!state.mn.invoices;
  return true;
}
/** Lo que rodea a la pantalla: menú, avisos y hora de la última actualización. */
function frame() {
  const ready = !!state?.updatedAt;
  for (const b of document.querySelectorAll('nav [data-view]')) {
    b.toggleAttribute('aria-current', b.dataset.view === (PARENT[current] || current));
    b.hidden = ready && !isShown(b.dataset.view);
  }
  $('#find').hidden = !ready; $('#clock').hidden = !ready || !state.demo;
  $('#demo').hidden = !ready || !state.demo;
  $('#update').hidden = !state?.newVersion;
  $('#updated').textContent = ready ? `Actualizado a las ${hour(state.updatedAt)}` : 'Cargando…';
  if (!ready) return false;
  $('#n-tareas').textContent = state.tasks.length || '';
  $('#n-clientes').textContent = new Set(state.tasks.map((t) => t.client).filter(Boolean)).size || '';
  if (state.demo) $('#clock').replaceChildren(...clockBox());
  return true;
}
function render() {
  if (state?.updatedAt && !isShown(current)) current = 'hoy';
  if (!frame()) return view.replaceChildren(empty('Cargando tus datos…'));
  document.title = 'Panel de Oficina';
  view.replaceChildren(...(views[current] || officeViews[current])().flat(Infinity).filter(Boolean));
}
function update(next) {
  state = next;
  // No se redibuja lo que la persona está escribiendo.
  const typing = current === 'ajustes' && view.querySelector('form') || ['search', 'my-name', 'find-client'].includes(document.activeElement?.id);
  if (!typing) return render();
  frame();
  view.querySelector('.links')?.replaceWith(connections());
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
