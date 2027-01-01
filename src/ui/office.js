// Pantallas de la oficina: tareas, agenda, clientes, expedientes, cobros y equipo.
// Comparte con app.js las piezas `el`, `card`, `item`, `due`, `toast`...
let opened = null; // cliente o expediente que se está viendo
let weekOffset = 0;
let board = true;
let clientSearch = '';
const LIMIT = 200; // filas que se dibujan como mucho; el resto se encuentra buscando

const office = () => state.office;
const me = () => office().workers.find((w) => w === viewAs) || office().workers.find(isMe) || office().workers[0];
const DONE = 'Hecha';
const euros = (n) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always', minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const day = (d) => new Date(d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: new Date(d).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
const inputDay = (d) => { if (!d) return ''; const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const duration = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`);
const isOverdue = (i) => !i.paid && !!i.due && dayDiff(i.due) < 0;
const dot = (text) => text && `${text}${text.endsWith('.') ? '' : '.'} `;
const caseName = (c) => `${c.id}, ${c.title}`;
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
const caseById = (id) => office().cases.find((c) => c.id === id);
const spent = (t) => t.spent + (office().timer?.taskId === t.id ? Math.floor((Date.now() - new Date(office().timer.since)) / 60000) : 0);

/** En el ejemplo todo cambia en memoria; con cuenta real solo se escriben tareas, y en Google Calendar. */
const saveTask = (id, changes) => (state.demo ? panelApi.office(changes.title === undefined ? 'moveTask' : 'saveTask', { ...changes, id }) : panelApi.saveTask(id, changes));
const canEdit = (t) => state.demo || (state.canEdit && t.canComplete);

async function run(job) {
  const res = await job;
  if (res.error || res.message) toast(res.error || res.message, !!res.error);
  render();
  return !res.error;
}
const openClient = (name) => { opened = name; go('cliente'); };
const openCase = (id) => { opened = id; go('expediente'); };
const link = (text, onclick) => el('button', { type: 'button', className: 'open', onclick }, text);
const button = (text, onclick, props = {}) => el('button', { type: 'button', className: 'small', onclick, ...props }, text);
const title = (text, ...actions) => el('div', { className: 'title' }, el('h1', {}, text), el('div', { className: 'actions' }, actions));
const main = (text, onclick) => el('button', { className: 'primary', onclick }, text);

function table(heads, rows, none) {
  if (!rows.length) return empty(none);
  return el('div', { className: 'scroll' }, el('table', {},
    el('thead', {}, el('tr', {}, heads.map((h) => el('th', { scope: 'col' }, h)))),
    el('tbody', {}, rows.map((cells) => el('tr', {}, cells.map((c) => el('td', {}, c)))))));
}

// ---------- Formularios ----------
const input = (label, name, props = {}) => el('label', {}, label, el('input', { name, autocomplete: 'off', ...props }));
const choice = (label, name, options, value = '') => el('label', {}, label, el('select', { name }, options.map((o) => {
  const [v, t] = Array.isArray(o) ? o : [o, o];
  return el('option', { value: v, selected: v === value }, t);
})));
function formDialog(heading, fields, save, send, extra) {
  const status = el('p', { role: 'status', className: 'error' });
  const submit = el('button', { className: 'primary' }, save);
  const form = el('form', {
    async onsubmit(e) {
      e.preventDefault();
      status.textContent = '';
      submit.disabled = true;
      const res = await send(Object.fromEntries(new FormData(form)));
      submit.disabled = false;
      if (res.error) { status.textContent = res.error; return; }
      dialog.close(); toast(res.message); render();
    },
  }, el('h2', {}, heading), fields, status,
  el('div', { className: 'actions' }, submit, el('button', { type: 'button', className: 'plain', onclick: () => dialog.close() }, 'Cancelar'), extra?.(() => dialog.close())));
  const dialog = el('dialog', { onclose: () => dialog.remove() }, form);
  document.body.append(dialog);
  dialog.showModal();
}
const clientOptions = () => [['', 'Sin cliente'], ...office().clients.map((c) => c.name).sort(byName)];
const caseOptions = () => [['', 'Sin expediente'], ...office().cases.map((c) => [c.id, `${c.id}, ${c.title} (${c.client})`])];
const workerOptions = () => [['', 'Sin asignar'], ...office().workers];

const suggest = (label, name, values, value) => [input(label, name, { value: value || '', list: `list-${name}` }), el('datalist', { id: `list-${name}` }, [...values].sort(byName).map((v) => el('option', { value: v })))];
function taskDialog(t) {
  if (!canEdit(t)) return taskInfo(t);
  const counting = office().timer?.taskId === t.id;
  formDialog('Tarea', [
    input('Qué hay que hacer', 'title', { value: t.title, required: true }),
    el('div', { className: 'pair' }, choice('Estado', 'status', office().statuses, t.status), choice('Prioridad', 'priority', ['Alta', 'Normal', 'Baja'], t.priority)),
    state.demo ? [
      el('div', { className: 'pair' }, choice('Trabajador', 'worker', workerOptions(), t.worker), input('Día', 'date', { type: 'date', value: inputDay(t.due) })),
      choice('Cliente', 'client', clientOptions(), t.client), choice('Expediente', 'caseId', caseOptions(), t.caseId),
      input('Tiempo previsto, en minutos', 'est', { type: 'number', min: 0, value: t.est }),
      el('p', { className: 'hint' }, `Tiempo dedicado: ${duration(spent(t))}`),
    ] : [
      el('div', { className: 'pair' }, el('div', {}, suggest('Trabajador', 'worker', office().workers, t.worker)), input('Día', 'date', { type: 'date', value: inputDay(t.due), required: true })),
      el('div', {}, suggest('Cliente', 'client', office().clients.map((c) => c.name), t.client)),
      el('p', { className: 'hint' }, 'Los cambios se guardan en Google Calendar.'),
    ],
  ], 'Guardar', (v) => saveTask(t.id, v),
  (close) => (state.demo ? t.status !== DONE && button(counting ? 'Parar el tiempo' : 'Contar el tiempo', () => { close(); run(panelApi.office('timer', { id: t.id })); })
    : t.url && button('Ver en Google Calendar', () => { close(); openItem(t); })));
}
/** Tareas que el panel solo puede leer: las de MN Program, Outlook o una serie que se repite. */
function taskInfo(t) {
  if (t.url) return openItem(t);
  toast(t.source ? `Esta tarea viene de ${t.source}: se cambia allí.` : 'Esta tarea no se puede cambiar desde el panel.');
}
const clientDialog = () => formDialog('Cliente nuevo', [
  input('Nombre', 'name', { required: true }), input('Persona de contacto (opcional)', 'contact'),
  el('div', { className: 'pair' }, input('Teléfono (opcional)', 'phone'), input('Correo (opcional)', 'email')),
  input('Dirección (opcional)', 'address'),
], 'Añadir cliente', (v) => panelApi.office('addClient', v));
const caseDialog = (client = '') => formDialog('Expediente nuevo', [
  input('De qué trata', 'title', { required: true }), choice('Cliente', 'client', clientOptions(), client),
  el('div', { className: 'pair' }, choice('Responsable', 'owner', workerOptions(), me()), input('Fecha límite (opcional)', 'date', { type: 'date' })),
], 'Abrir expediente', (v) => panelApi.office('addCase', v));
const noteDialog = (client, caseId = '') => formDialog('Apuntar en el historial', [
  choice('Tipo', 'kind', ['Nota', 'Llamada', 'Correo', 'WhatsApp']), input('Qué ha pasado', 'text', { required: true }),
], 'Apuntar', (v) => panelApi.office('addNote', { ...v, client, caseId, who: me() }));

// ---------- Piezas ----------
function officeTasks(tasks, second) {
  if (!tasks.length) return empty('Nada pendiente.');
  return el('ul', {}, [...tasks].sort(byDue).map((t) => {
    const who = second(t);
    const check = el('input', { type: 'checkbox', title: 'Marcar como hecha', 'aria-label': `Marcar como hecha: ${t.title}`, onchange: () => { check.disabled = true; run(saveTask(t.id, { status: DONE })); } });
    return el('li', { className: canEdit(t) ? 'task' : '' }, canEdit(t) && check,
      el('div', {}, link(t.title, () => taskDialog(t)), el('div', { className: 'sub' }, who && [who, /\.$/.test(who.textContent ?? who) ? ' ' : '. '], due(t.due), t.status !== 'Por hacer' && `. ${t.status}`, t.source && `. De ${t.source}`)));
  }));
}
function historyList(rows) {
  if (!rows.length) return empty('Todavía no hay nada apuntado.');
  return el('ul', {}, [...rows].sort((a, b) => b.date.localeCompare(a.date)).map((h) => el('li', {}, el('div', {}, h.text), el('div', { className: 'sub' }, `${h.kind}, ${day(h.date)}, ${h.who}`))));
}
const docList = (docs) => (docs.length ? el('ul', {}, docs.map((d) => el('li', {}, el('div', {}, d.name), el('div', { className: 'sub' }, day(d.date))))) : empty('No hay documentos.'));
function progress(c) {
  const all = office().tasks.filter((t) => t.caseId === c.id);
  return all.length ? `${all.filter((t) => t.status === DONE).length} de ${all.length} tareas` : 'Sin tareas';
}
const deadline = (c) => (c.phase === 'Cerrado' ? 'Cerrado' : c.deadline ? el('span', { className: dayDiff(c.deadline) < 0 ? 'late' : dayDiff(c.deadline) <= 3 ? 'due-today' : '' }, day(c.deadline)) : 'Sin fecha');
const openCaseLink = (c) => (state.demo ? link(caseName(c), () => openCase(c.id)) : caseName(c));
const caseTable = (cases, withClient = true) => table(['Expediente', withClient && 'Cliente', 'Responsable', 'Fase', state.demo && 'Avance', 'Fecha límite'].filter(Boolean),
  cases.slice(0, LIMIT).map((c) => [openCaseLink(c), ...(withClient ? [c.client ? link(c.client, () => openClient(c.client)) : ''] : []), c.owner || 'Sin asignar', c.phase || 'Sin indicar', ...(state.demo ? [progress(c)] : []), deadline(c)]), 'No hay expedientes.');
const invoiceState = (i) => (i.paid ? i.paid === true ? 'Cobrada' : `Cobrada el ${day(i.paid)}` : !i.due ? 'Pendiente' : el('span', { className: isOverdue(i) ? 'late' : '' }, isOverdue(i) ? `Vencida el ${day(i.due)}` : `Vence el ${day(i.due)}`));
const invoiceTable = (rows, withClient = true) => table(['Factura', withClient && 'Cliente', 'Concepto', 'Importe', 'Estado', state.demo && ''].filter((h) => h !== false),
  [...rows].sort((a, b) => !!a.paid - !!b.paid || (a.due || '9').localeCompare(b.due || '9')).slice(0, LIMIT).map((i) => [i.id, ...(withClient ? [i.client ? link(i.client, () => openClient(i.client)) : ''] : []), i.concept, el('span', { className: 'num' }, euros(i.amount)), invoiceState(i),
    ...(state.demo ? [i.paid ? '' : button('Marcar cobrada', () => run(panelApi.office('payInvoice', { id: i.id })))] : [])]), 'No hay facturas.');
const more = (list) => list.length > LIMIT && el('p', { className: 'sub note' }, `Se ven los primeros ${LIMIT} de ${list.length}. Usa el buscador para llegar al resto.`);
const meetingList = (events) => (events.length ? el('ul', {}, events.slice(0, 12).map((e) => item(true, 'Abrir la cita', () => openItem(e), {}, el('div', {}, e.title), el('div', { className: 'sub' }, `${dayName(e.start)}${e.allDay ? '' : `, ${hour(e.start)}`}`)))) : empty('No hay citas.'));
const mailList = (mails) => (mails.length ? el('ul', {}, mails.map((m) => item(true, 'Abrir el correo', () => openMail(m), {}, el('div', {}, m.subject), el('div', { className: 'sub' }, mailTime(m.date))))) : empty('No hay correos sin leer.'));

/** Lo que no puede esperar, junto en un solo sitio. */
function attentionPanel() {
  const rows = [
    ...state.tasks.filter(isLate).sort(byDue).map((t) => [t.title, t.client || workerOf(t), due(t.due), () => taskDialog(t)]),
    ...office().invoices.filter(isOverdue).map((i) => [`Cobrar la factura ${i.id}`, `${i.client}, ${euros(i.amount)}`, el('span', { className: 'late' }, `Vencida el ${day(i.due)}`), () => go('cobros')]),
    ...office().cases.filter((c) => c.phase !== 'Cerrado' && c.deadline && dayDiff(c.deadline) <= 5).map((c) => [caseName(c), c.client, el('span', { className: dayDiff(c.deadline) < 0 ? 'late' : 'due-today' }, `Fecha límite: ${day(c.deadline)}`), () => (state.demo ? openCase(c.id) : go('expedientes'))]),
  ];
  if (!state.connected.tasks && !rows.length) return card('Necesita atención', null, null, noTasks());
  return card('Necesita atención', String(rows.length), null, rows.length
    ? el('ul', {}, rows.slice(0, 12).map(([text, who, when, open]) => item(true, 'Abrir', open, {}, el('div', {}, text), el('div', { className: 'sub' }, dot(who), when))))
    : empty('Todo al día.'), rows.length > 12 && el('p', { className: 'sub' }, `Y ${rows.length - 12} más.`));
}

/** Fichaje de quien usa este ordenador, siempre a mano en la barra lateral. */
function clockBox() {
  const shift = office().shifts[me()];
  const last = shift.at(-1)?.type;
  const clock = (type, text) => button(text, () => run(panelApi.office('clock', { worker: me(), type })));
  const label = last === 'in' ? 'Trabajando' : last === 'pause' ? 'En pausa' : last === 'out' ? 'Jornada terminada' : 'Sin fichar';
  return [el('p', {}, `${label}${shift.length ? `, ${duration(workedToday(me()))}` : ''}`),
    el('div', { className: 'clock' }, last === 'in' ? [clock('pause', 'Pausa'), clock('out', 'Salida')] : last === 'pause' ? [clock('in', 'Seguir'), clock('out', 'Salida')] : clock('in', 'Fichar entrada'))];
}
function workedToday(worker) {
  let total = 0, since = null;
  for (const s of office().shifts[worker]) {
    if (s.type === 'in') since = new Date(s.at);
    else if (since) { total += new Date(s.at) - since; since = null; }
  }
  return Math.round((total + (since ? Date.now() - since : 0)) / 60000);
}

// ---------- Pantallas ----------
function kanban(tasks) {
  return el('div', { className: 'board' }, office().statuses.map((status) => {
    const list = tasks.filter((t) => t.status === status).sort(byDue);
    const column = el('section', {
      'aria-label': status,
      ondragover: (e) => { e.preventDefault(); column.classList.add('over'); },
      ondragleave: () => column.classList.remove('over'),
      ondrop: (e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (tasks.some((t) => t.id === id)) run(saveTask(id, { status })); column.classList.remove('over'); },
    }, el('div', { className: 'head' }, el('h2', {}, status), el('span', {}, String(list.length))),
    list.length ? el('ul', {}, list.map((t) => el('li', { draggable: canEdit(t), ondragstart: (e) => e.dataTransfer.setData('text/plain', t.id) },
      el('button', { onclick: () => taskDialog(t) }, el('div', {}, t.title),
        el('div', { className: 'sub' }, [workerOf(t), t.client].filter(Boolean).join(', ')),
        el('div', { className: 'sub' }, t.status === DONE ? state.demo && `Dedicado: ${duration(t.spent)}` : [due(t.due), t.priority === 'Alta' && ', prioridad alta', t.source && `. De ${t.source}`]),
        office().timer?.taskId === t.id && el('div', { className: 'due-today' }, `Contando: ${duration(spent(t))}`))))) : empty('Ninguna.'));
    return column;
  }));
}

const officeViews = {
  tareas() {
    if (!state.connected.tasks) return [el('h1', {}, 'Tareas'), noTasks()];
    const results = el('div');
    const draw = () => {
      const q = fold(search);
      const match = (t) => (!worker || workerOf(t) === worker) && fold(`${t.title} ${t.client}`).includes(q);
      const found = (board ? office().tasks : state.tasks).filter(match);
      results.replaceChildren(!found.length ? (office().tasks.length ? empty('Ninguna tarea coincide con la búsqueda.') : noPending()) : board ? kanban(found)
        : workerColumns(found));
    };
    const names = [...new Set(office().tasks.map(workerOf))].sort(byName);
    if (!names.includes(worker)) worker = '';
    const mode = (value, text) => el('button', { type: 'button', 'aria-pressed': String(board === value), onclick: () => { board = value; render(); } }, text);
    draw();
    return [
      title('Tareas', state.canAdd && main('Añadir tarea', () => addDialog('task'))),
      el('p', { className: 'lead' }, `${count(state.tasks.length, 'pendiente', 'pendientes')}, ${count(state.tasks.filter(isLate).length, 'atrasada', 'atrasadas')}.`),
      mnErrors(),
      el('div', { className: 'tools' },
        el('div', { className: 'switch' }, mode(true, 'Tablero'), mode(false, 'Por trabajador')),
        el('input', { type: 'search', id: 'search', placeholder: 'Buscar tarea o cliente', 'aria-label': 'Buscar tarea o cliente', value: search, oninput: (e) => { search = e.target.value; draw(); } }),
        el('select', { 'aria-label': 'Trabajador', onchange: (e) => { worker = e.target.value; draw(); } },
          el('option', { value: '' }, 'Todos los trabajadores'), names.map((n) => el('option', { value: n, selected: n === worker }, n)))),
      results,
    ];
  },
  agenda() {
    const first = startOfDay(new Date());
    first.setDate(first.getDate() - ((first.getDay() + 6) % 7) + weekOffset * 7);
    const days = Array.from({ length: 7 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
    const move = (n) => () => { weekOffset = n; render(); };
    // Fuera de la oficina de ejemplo se guardan dos meses hacia cada lado.
    const limit = (n) => !state.demo && Math.abs(n) > 8;
    const same = (a, b) => startOfDay(a).getTime() === startOfDay(b).getTime();
    return [
      title('Agenda', button('Semana anterior', move(weekOffset - 1), { disabled: limit(weekOffset - 1) }), button('Hoy', move(0)), button('Semana siguiente', move(weekOffset + 1), { disabled: limit(weekOffset + 1) }), state.canAdd && main('Añadir cita', () => addDialog('event'))),
      el('p', { className: 'lead' }, `Del ${day(days[0])} al ${day(days[6])}.${state.canAdd ? ' Las citas son las de tu Google Calendar. ' : ''}`, state.canAdd && link('Abrir Google Calendar', () => (state.demo ? toast('En el programa, con tu cuenta conectada, se abrirá Google Calendar.') : panelApi.openCalendar()))),
      state.errors.calendar && el('p', { className: 'error' }, state.errors.calendar),
      el('div', { className: 'scroll' }, el('div', { className: 'week' }, days.map((d) => {
        const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
        const events = (state.agenda || state.events).filter((e) => new Date(e.start) < next && (new Date(e.end) > d || same(e.start, d)));
        const tasks = state.tasks.filter((t) => t.due && same(t.due, d));
        const cases = office().cases.filter((c) => c.deadline && c.phase !== 'Cerrado' && same(c.deadline, d));
        return el('section', { className: same(d, new Date()) ? 'now' : '' }, el('h2', {}, cap(d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' }))),
          events.map((e) => el('button', { className: 'slot', onclick: () => openItem(e) }, el('strong', {}, e.allDay ? 'Todo el día' : same(e.start, d) ? hour(e.start) : 'Sigue'), ` ${e.title}`)),
          tasks.map((t) => el('button', { className: 'slot light', onclick: () => taskDialog(t) }, el('strong', {}, t.source || 'Tarea'), ` ${t.title}`)),
          cases.map((c) => el('button', { className: 'slot limit', onclick: () => (state.demo ? openCase(c.id) : go('expedientes')) }, el('strong', {}, 'Límite'), ` ${caseName(c)}`)),
          state.canAdd && el('button', { className: 'slot add', 'aria-label': `Añadir el ${day(d)}`, onclick: () => addDialog('event', { date: inputDay(d) }) }, 'Añadir'));
      }))),
    ];
  },
  clientes() {
    const withCases = state.demo || state.mn.cases, withInvoices = state.demo || state.mn.invoices;
    const group = (list) => { const m = new Map(); for (const x of list) m.set(x.client, [...(m.get(x.client) || []), x]); return (name) => m.get(name) || []; };
    const tasksOf = group([...state.tasks].sort(byDue)), casesOf = group(office().cases.filter((c) => c.phase !== 'Cerrado')), owedBy = group(office().invoices.filter((i) => !i.paid));
    const meetingOf = group((state.agenda || state.events).filter((e) => e.client && new Date(e.end) >= new Date()).sort((a, b) => a.start.localeCompare(b.start)));
    const urgency = (c) => { const t = tasksOf(c.name)[0]; return t ? t.due || '8' : '9'; };
    const sorted = office().clients.slice().sort((a, b) => urgency(a).localeCompare(urgency(b)) || byName(a.name, b.name));
    const results = el('div');
    const draw = () => {
      const q = fold(clientSearch);
      const found = sorted.filter((c) => fold([c.name, c.contact, c.phone, c.email].join(' ')).includes(q));
      results.replaceChildren(...[table(['Cliente', 'Teléfono', 'Tareas pendientes', 'Próxima cita', withCases && 'Expedientes abiertos', withInvoices && 'Por cobrar'].filter(Boolean), found.slice(0, LIMIT).map((c) => {
        const tasks = tasksOf(c.name), late = tasks.filter(isLate).length, owed = owedBy(c.name), next = meetingOf(c.name)[0];
        return [link(c.name, () => openClient(c.name)), c.phone, late ? el('span', { className: 'late' }, `${tasks.length}, ${count(late, 'atrasada', 'atrasadas')}`) : String(tasks.length),
          next ? dayName(next.start) : 'Ninguna', ...(withCases ? [String(casesOf(c.name).length)] : []),
          ...(withInvoices ? [el('span', { className: owed.some(isOverdue) ? 'late' : '' }, euros(sum(owed, (i) => i.amount)))] : [])];
      }), office().clients.length ? 'Ningún cliente coincide con la búsqueda.' : 'Todavía no hay clientes. Salen solos al poner el cliente en una tarea o una cita, o al añadir el listado de clientes de MN Program en Ajustes.'), more(found)].filter(Boolean));
    };
    draw();
    return [
      title('Clientes', state.demo && main('Añadir cliente', clientDialog)),
      el('p', { className: 'lead' }, 'Primero los que tienen lo más urgente. Cada ficha junta sus tareas, citas, correos, expedientes y cobros.'),
      mnErrors(),
      el('div', { className: 'tools' }, el('input', { type: 'search', id: 'find-client', placeholder: 'Buscar por nombre, teléfono o correo', 'aria-label': 'Buscar cliente', value: clientSearch, oninput: (e) => { clientSearch = e.target.value; draw(); } })),
      results,
    ];
  },
  cliente() {
    const c = office().clients.find((x) => x.name === opened);
    const demoOnly = (...x) => state.demo && x;
    if (!c) return officeViews.clientes();
    const of = (list) => list.filter((x) => x.client === c.name);
    const meetings = of(state.agenda || state.events).filter((e) => new Date(e.end) >= new Date());
    return [
      el('button', { className: 'link back', onclick: () => go('clientes') }, 'Todos los clientes'),
      title(c.name, demoOnly(button('Abrir expediente', () => caseDialog(c.name)), button('Apuntar en el historial', () => noteDialog(c.name))),
        c.email && button('Escribir correo', () => (state.demo ? toast('En el programa se abrirá Gmail con su dirección ya puesta.') : panelApi.writeMail(c.email.split(/[\s;,]+/)[0]))), state.canAdd && main('Añadir cita o tarea', () => addDialog('task', { client: c.name }))),
      el('p', { className: 'lead' }, [c.contact, c.phone, c.email, c.address].filter(Boolean).join(', ') || (state.demo || state.mn.clients ? 'Sin datos de contacto.' : 'Para ver su teléfono y su correo, añade el listado de clientes de MN Program en Ajustes.')),
      el('div', { className: 'cols' },
        card('Tareas pendientes', null, null, officeTasks(of(state.tasks), workerOf)),
        card('Próximas citas', null, null, meetingList(meetings)),
        card('Correos sin leer', null, null, mailList(state.mails.filter((m) => (m.client ?? m.from) === c.name)))),
      (state.demo || state.mn.cases) && [el('h2', { className: 'section' }, 'Expedientes'), caseTable(of(office().cases), false)],
      (state.demo || state.mn.invoices) && [el('h2', { className: 'section' }, 'Cobros'), invoiceTable(of(office().invoices), false)],
      demoOnly(el('h2', { className: 'section' }, 'Documentos'), el('div', { className: 'panel' }, docList(of(office().docs))),
        el('h2', { className: 'section' }, 'Historial'), el('div', { className: 'panel' }, historyList(of(office().history)))),
    ];
  },
  expedientes() {
    const open = office().cases.filter((c) => c.phase !== 'Cerrado').sort((a, b) => (a.deadline || '9').localeCompare(b.deadline || '9'));
    return [
      title('Expedientes', state.demo && main('Abrir expediente', () => caseDialog())),
      el('p', { className: 'lead' }, `${count(open.length, 'expediente abierto', 'expedientes abiertos')}, primero el que antes vence.${state.demo ? '' : ` Listado de MN Program del ${day(state.mn.cases.updated)}.`}`), mnErrors(),
      caseTable(open), more(open),
      el('h2', { className: 'section' }, 'Cerrados'), caseTable(office().cases.filter((c) => c.phase === 'Cerrado')),
    ];
  },
  expediente() {
    const c = caseById(opened);
    if (!c) return officeViews.expedientes();
    const of = (list) => list.filter((x) => x.caseId === c.id);
    return [
      el('button', { className: 'link back', onclick: () => go('expedientes') }, 'Todos los expedientes'),
      title(`${c.id}, ${c.title}`, button('Apuntar en el historial', () => noteDialog(c.client, c.id)), main('Añadir tarea', () => addDialog('task', { client: c.client, caseId: c.id }))),
      el('p', { className: 'lead' }, link(c.client, () => openClient(c.client)), `. Responsable: ${c.owner || 'sin asignar'}. Abierto el ${day(c.opened)}. Fecha límite: `, c.deadline ? day(c.deadline) : 'sin fecha', '.'),
      el('div', { className: 'phases', role: 'group', 'aria-label': 'Fase del expediente' }, office().phases.map((p) => el('button', { 'aria-pressed': String(p === c.phase), onclick: () => p !== c.phase && run(panelApi.office('movePhase', { id: c.id, phase: p })) }, p))),
      el('div', { className: 'cols' },
        card('Tareas', progress(c), null, officeTasks(of(state.tasks), workerOf)),
        card('Documentos', null, null, docList(of(office().docs))),
        card('Tiempo', null, null, el('p', {}, `Previsto: ${duration(sum(of(office().tasks), (t) => t.est))}`), el('p', {}, `Dedicado: ${duration(sum(of(office().tasks), spent))}`))),
      el('h2', { className: 'section' }, 'Historial'), el('div', { className: 'panel' }, historyList(of(office().history))),
    ];
  },
  cobros() {
    const owed = office().invoices.filter((i) => !i.paid), now = new Date();
    const paid = office().invoices.filter((i) => i.paid && new Date(i.paid).getMonth() === now.getMonth() && new Date(i.paid).getFullYear() === now.getFullYear());
    const figure = (label, list, late) => el('div', {}, el('dt', {}, label), el('dd', { className: late && list.length ? 'late' : '' }, euros(sum(list, (i) => i.amount))));
    return [
      el('h1', {}, 'Cobros'),
      el('p', { className: 'lead' }, `Aquí se siguen los cobros. Las facturas oficiales se siguen haciendo en MN Program.${state.demo ? '' : ` Listado del ${day(state.mn.invoices.updated)}.`}`), mnErrors(),
      el('dl', { className: 'figures' }, figure('Por cobrar', owed), figure('Vencido', owed.filter(isOverdue), true), state.demo && figure('Cobrado este mes', paid)),
      el('h2', { className: 'section' }, 'Facturas'), invoiceTable(office().invoices), more(office().invoices),
      state.demo && [el('h2', { className: 'section' }, 'Presupuestos'),
      table(['Presupuesto', 'Cliente', 'Concepto', 'Importe', 'Estado', ''], office().quotes.map((q) => [q.id, link(q.client, () => openClient(q.client)), q.concept, el('span', { className: 'num' }, euros(q.amount)), q.status,
        q.status === 'Enviado' ? button('Marcar aceptado', () => run(panelApi.office('acceptQuote', { id: q.id }))) : '']), 'No hay presupuestos.')],
    ];
  },
  equipo() {
    const name = { in: 'Trabajando', pause: 'En pausa', out: 'Ha salido' }, step = { in: 'entrada', pause: 'pausa', out: 'salida' };
    return [
      el('h1', {}, 'Equipo'),
      el('p', { className: 'lead' }, 'La jornada de hoy y el trabajo que tiene cada uno.'),
      el('h2', { className: 'section' }, 'Jornada'),
      table(['Persona', 'Ahora', 'Hoy', 'Esta semana', 'Fichajes de hoy'], office().workers.map((w) => {
        const shift = office().shifts[w], today = workedToday(w);
        return [w, name[shift.at(-1)?.type] || 'Sin fichar', duration(today), duration(office().week[w] + today), shift.map((s, i) => `${hour(s.at)} ${s.type === 'in' && i ? 'vuelta' : step[s.type]}`).join(', ') || 'Ninguno'];
      }), ''),
      el('h2', { className: 'section' }, 'Carga de trabajo'),
      table(['Persona', 'Pendientes', 'Atrasadas', 'Hechas', 'Tiempo previsto', 'Tiempo dedicado'], office().workers.map((w) => {
        const all = office().tasks.filter((t) => t.worker === w), open = all.filter((t) => t.status !== DONE), late = open.filter(isLate).length;
        return [w, String(open.length), el('span', { className: late ? 'late' : '' }, String(late)), String(all.length - open.length), duration(sum(all, (t) => t.est)), duration(sum(all, spent))];
      }), ''),
      el('h2', { className: 'section' }, 'Tiempo por cliente'),
      table(['Cliente', 'Previsto', 'Dedicado', 'Diferencia'], office().clients.map((c) => {
        const all = office().tasks.filter((t) => t.client === c.name), est = sum(all, (t) => t.est), real = sum(all, spent);
        return [link(c.name, () => openClient(c.name)), duration(est), duration(real), real > est ? el('span', { className: 'late' }, `${duration(real - est)} de más`) : `Quedan ${duration(est - real)}`];
      }), ''),
    ];
  },
  buscar() {
    const q = fold($('#find').value);
    const has = (...v) => fold(v.join(' ')).includes(q);
    const groups = [
      ['Clientes', office().clients.filter((c) => has(c.name, c.contact, c.phone, c.email)).map((c) => [c.name, c.phone, () => openClient(c.name)])],
      ['Expedientes', office().cases.filter((c) => has(c.id, c.title, c.client)).map((c) => [caseName(c), c.client, () => (state.demo ? openCase(c.id) : openClient(c.client))])],
      ['Tareas', office().tasks.filter((t) => has(t.title, t.client)).map((t) => [t.title, `${workerOf(t)}, ${t.status.toLowerCase()}`, () => taskDialog(t)])],
      ['Citas', (state.agenda || state.events).filter((e) => has(e.title, e.location, e.client)).map((e) => [e.title, `${dayName(e.start)}, ${hour(e.start)}`, () => openItem(e)])],
      ['Correos', state.mails.filter((m) => has(m.from, m.subject)).map((m) => [m.subject, m.from, () => openMail(m)])],
      ['Documentos', office().docs.filter((d) => has(d.name, d.client)).map((d) => [d.name, d.client, () => openClient(d.client)])],
      ['Facturas', office().invoices.filter((i) => has(i.id, i.client, i.concept)).map((i) => [`${i.id}, ${i.concept}`, i.client, () => go('cobros')])],
    ].filter(([, rows]) => rows.length);
    return [
      el('h1', {}, 'Buscar'), el('p', { className: 'lead' }, groups.length ? `Resultados para "${$('#find').value.trim()}".` : 'No hay nada que coincida.'),
      el('div', { className: 'cols' }, groups.map(([name, rows]) => card(name, String(rows.length), null, el('ul', {}, rows.slice(0, 30).map(([a, b, open]) => item(true, 'Abrir', open, {}, el('div', {}, a), el('div', { className: 'sub' }, b))))))),
    ];
  },
};
