// Pantallas de la oficina centralizada. Solo salen cuando hay datos de oficina (`state.office`).
// Comparte con app.js las piezas `el`, `card`, `item`, `due`, `toast`...
let opened = null; // cliente o expediente que se está viendo
let weekOffset = 0;
let board = true;

const office = () => state.office;
const me = () => office().workers.find((w) => w === viewAs) || office().workers.find(isMe) || office().workers[0];
const DONE = 'Hecha';
const euros = (n) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const day = (d) => new Date(d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: new Date(d).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
const inputDay = (d) => { if (!d) return ''; const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const duration = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`);
const isOverdue = (i) => !i.paid && dayDiff(i.due) < 0;
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
const caseById = (id) => office().cases.find((c) => c.id === id);
const spent = (t) => t.spent + (office().timer?.taskId === t.id ? Math.floor((Date.now() - new Date(office().timer.since)) / 60000) : 0);

async function run(action, payload) {
  const res = await panelApi.office(action, payload);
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
function formDialog(heading, fields, save, onsave, extra) {
  const status = el('p', { role: 'status', className: 'error' });
  const form = el('form', {
    async onsubmit(e) {
      e.preventDefault();
      status.textContent = '';
      const [action, payload] = onsave(Object.fromEntries(new FormData(form)));
      const res = await panelApi.office(action, payload);
      if (res.error) { status.textContent = res.error; return; }
      dialog.close(); toast(res.message); render();
    },
  }, el('h2', {}, heading), fields, status,
  el('div', { className: 'actions' }, el('button', { className: 'primary' }, save), el('button', { type: 'button', className: 'plain', onclick: () => dialog.close() }, 'Cancelar'), extra?.(() => dialog.close())));
  const dialog = el('dialog', { onclose: () => dialog.remove() }, form);
  document.body.append(dialog);
  dialog.showModal();
}
const clientOptions = () => [['', 'Sin cliente'], ...office().clients.map((c) => c.name).sort(byName)];
const caseOptions = () => [['', 'Sin expediente'], ...office().cases.map((c) => [c.id, `${c.id}, ${c.title} (${c.client})`])];
const workerOptions = () => [['', 'Sin asignar'], ...office().workers];

function taskDialog(t) {
  const counting = office().timer?.taskId === t.id;
  formDialog('Tarea', [
    input('Qué hay que hacer', 'title', { value: t.title, required: true }),
    el('div', { className: 'pair' }, choice('Estado', 'status', office().statuses, t.status), choice('Prioridad', 'priority', ['Alta', 'Normal', 'Baja'], t.priority)),
    el('div', { className: 'pair' }, choice('Trabajador', 'worker', workerOptions(), t.worker), input('Día', 'date', { type: 'date', value: inputDay(t.due) })),
    choice('Cliente', 'client', clientOptions(), t.client),
    choice('Expediente', 'caseId', caseOptions(), t.caseId),
    input('Tiempo previsto, en minutos', 'est', { type: 'number', min: 0, value: t.est }),
    el('p', { className: 'hint' }, `Tiempo dedicado: ${duration(spent(t))}`),
  ], 'Guardar', (v) => ['saveTask', { ...v, id: t.id }],
  (close) => t.status !== DONE && button(counting ? 'Parar el tiempo' : 'Contar el tiempo', () => { close(); run('timer', { id: t.id }); }));
}
const clientDialog = () => formDialog('Cliente nuevo', [
  input('Nombre', 'name', { required: true }), input('Persona de contacto (opcional)', 'contact'),
  el('div', { className: 'pair' }, input('Teléfono (opcional)', 'phone'), input('Correo (opcional)', 'email')),
  input('Dirección (opcional)', 'address'),
], 'Añadir cliente', (v) => ['addClient', v]);
const caseDialog = (client = '') => formDialog('Expediente nuevo', [
  input('De qué trata', 'title', { required: true }), choice('Cliente', 'client', clientOptions(), client),
  el('div', { className: 'pair' }, choice('Responsable', 'owner', workerOptions(), me()), input('Fecha límite (opcional)', 'date', { type: 'date' })),
], 'Abrir expediente', (v) => ['addCase', v]);
const noteDialog = (client, caseId = '') => formDialog('Apuntar en el historial', [
  choice('Tipo', 'kind', ['Nota', 'Llamada', 'Correo', 'WhatsApp']), input('Qué ha pasado', 'text', { required: true }),
], 'Apuntar', (v) => ['addNote', { ...v, client, caseId, who: me() }]);

// ---------- Piezas ----------
function officeTasks(tasks, second) {
  if (!tasks.length) return empty('Nada pendiente.');
  return el('ul', {}, [...tasks].sort(byDue).map((t) => el('li', { className: 'task' },
    el('input', { type: 'checkbox', title: 'Marcar como hecha', 'aria-label': `Marcar como hecha: ${t.title}`, onchange: () => run('moveTask', { id: t.id, status: DONE }) }),
    el('div', {}, link(t.title, () => taskDialog(t)), el('div', { className: 'sub' }, second(t) && `${second(t)}. `, due(t.due))))));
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
const caseTable = (cases, withClient = true) => table(['Expediente', withClient && 'Cliente', 'Responsable', 'Fase', 'Avance', 'Fecha límite'].filter(Boolean),
  cases.map((c) => [link(`${c.id}, ${c.title}`, () => openCase(c.id)), ...(withClient ? [link(c.client, () => openClient(c.client))] : []), c.owner || 'Sin asignar', c.phase, progress(c), deadline(c)]), 'No hay expedientes.');
const invoiceState = (i) => (i.paid ? `Cobrada el ${day(i.paid)}` : el('span', { className: isOverdue(i) ? 'late' : '' }, isOverdue(i) ? `Vencida el ${day(i.due)}` : `Vence el ${day(i.due)}`));
const invoiceTable = (rows, withClient = true) => table(['Factura', withClient && 'Cliente', 'Concepto', 'Importe', 'Estado', ''].filter((h) => h !== false),
  [...rows].sort((a, b) => !!a.paid - !!b.paid || a.due.localeCompare(b.due)).map((i) => [i.id, ...(withClient ? [link(i.client, () => openClient(i.client))] : []), i.concept, el('span', { className: 'num' }, euros(i.amount)), invoiceState(i),
    i.paid ? '' : button('Marcar cobrada', () => run('payInvoice', { id: i.id }))]), 'No hay facturas.');

/** Lo que no puede esperar, junto en un solo sitio. */
function attentionPanel() {
  const rows = [
    ...state.tasks.filter(isLate).sort(byDue).map((t) => [t.title, t.client || workerOf(t), due(t.due), () => taskDialog(t)]),
    ...office().invoices.filter(isOverdue).map((i) => [`Cobrar la factura ${i.id}`, `${i.client}, ${euros(i.amount)}`, el('span', { className: 'late' }, `Vencida el ${day(i.due)}`), () => go('cobros')]),
    ...office().cases.filter((c) => c.phase !== 'Cerrado' && c.deadline && dayDiff(c.deadline) <= 5).map((c) => [`${c.id}, ${c.title}`, c.client, el('span', { className: dayDiff(c.deadline) < 0 ? 'late' : 'due-today' }, `Fecha límite: ${day(c.deadline)}`), () => openCase(c.id)]),
  ];
  return card('Necesita atención', String(rows.length), null, rows.length
    ? el('ul', {}, rows.map(([text, who, when, open]) => item(true, 'Abrir', open, {}, el('div', {}, text), el('div', { className: 'sub' }, `${who}. `, when))))
    : empty('Todo al día.'));
}

/** Fichaje de quien usa este ordenador, siempre a mano en la barra lateral. */
function clockBox() {
  const shift = office().shifts[me()];
  const last = shift.at(-1)?.type;
  const clock = (type, text) => button(text, () => run('clock', { worker: me(), type }));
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
      ondrop: (e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (tasks.some((t) => t.id === id)) run('moveTask', { id, status }); column.classList.remove('over'); },
    }, el('div', { className: 'head' }, el('h2', {}, status), el('span', {}, String(list.length))),
    list.length ? el('ul', {}, list.map((t) => el('li', { draggable: true, ondragstart: (e) => e.dataTransfer.setData('text/plain', t.id) },
      el('button', { onclick: () => taskDialog(t) }, el('div', {}, t.title),
        el('div', { className: 'sub' }, [workerOf(t), t.client].filter(Boolean).join(', ')),
        el('div', { className: 'sub' }, t.status === DONE ? `Dedicado: ${duration(t.spent)}` : [due(t.due), t.priority === 'Alta' && ', prioridad alta']),
        office().timer?.taskId === t.id && el('div', { className: 'due-today' }, `Contando: ${duration(spent(t))}`))))) : empty('Ninguna.'));
    return column;
  }));
}

const officeViews = {
  tareas() {
    const results = el('div');
    const draw = () => {
      const q = search.toLowerCase();
      const match = (t) => (!worker || workerOf(t) === worker) && `${t.title} ${t.client}`.toLowerCase().includes(q);
      const found = (board ? office().tasks : state.tasks).filter(match);
      results.replaceChildren(!found.length ? empty('Ninguna tarea coincide con la búsqueda.') : board ? kanban(found)
        : el('div', { className: 'cols' }, [...new Set(found.map(workerOf))].sort(byName).map((w) => { const l = found.filter((t) => workerOf(t) === w); return card(w, String(l.length), null, officeTasks(l, (t) => t.client)); })));
    };
    const names = [...new Set(office().tasks.map(workerOf))].sort(byName);
    if (!names.includes(worker)) worker = '';
    const mode = (value, text) => el('button', { type: 'button', 'aria-pressed': String(board === value), onclick: () => { board = value; render(); } }, text);
    draw();
    return [
      title('Tareas', main('Añadir tarea', () => addDialog('task'))),
      el('p', { className: 'lead' }, `${count(state.tasks.length, 'pendiente', 'pendientes')}, ${count(state.tasks.filter(isLate).length, 'atrasada', 'atrasadas')}.`),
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
    const limit = (n) => !state.office && Math.abs(n) > 8;
    const openTask = (t) => (state.office ? taskDialog(t) : t.url ? openItem(t) : go('tareas'));
    const same = (a, b) => startOfDay(a).getTime() === startOfDay(b).getTime();
    return [
      title('Agenda', button('Semana anterior', move(weekOffset - 1), { disabled: limit(weekOffset - 1) }), button('Hoy', move(0)), button('Semana siguiente', move(weekOffset + 1), { disabled: limit(weekOffset + 1) }), state.canAdd && main('Añadir cita', () => addDialog('event'))),
      el('p', { className: 'lead' }, `Del ${day(days[0])} al ${day(days[6])}.${state.canAdd ? ' Las citas son las de tu Google Calendar. ' : ''}`, state.canAdd && link('Abrir Google Calendar', () => (state.demo ? toast('En el programa, con tu cuenta conectada, se abrirá Google Calendar.') : panelApi.openCalendar()))),
      state.errors.calendar && el('p', { className: 'error' }, state.errors.calendar),
      el('div', { className: 'scroll' }, el('div', { className: 'week' }, days.map((d) => {
        const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
        const events = (state.agenda || state.events).filter((e) => new Date(e.start) < next && (new Date(e.end) > d || same(e.start, d)));
        const tasks = state.tasks.filter((t) => t.due && same(t.due, d));
        const cases = (state.office?.cases || []).filter((c) => c.deadline && c.phase !== 'Cerrado' && same(c.deadline, d));
        return el('section', { className: same(d, new Date()) ? 'now' : '' }, el('h2', {}, cap(d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' }))),
          events.map((e) => el('button', { className: 'slot', onclick: () => openItem(e) }, el('strong', {}, e.allDay ? 'Todo el día' : same(e.start, d) ? hour(e.start) : 'Sigue'), ` ${e.title}`)),
          tasks.map((t) => el('button', { className: 'slot light', onclick: () => openTask(t) }, el('strong', {}, t.source || 'Tarea'), ` ${t.title}`)),
          cases.map((c) => el('button', { className: 'slot limit', onclick: () => openCase(c.id) }, el('strong', {}, 'Límite'), ` ${c.id}, ${c.title}`)),
          state.canAdd && el('button', { className: 'slot add', 'aria-label': `Añadir el ${day(d)}`, onclick: () => addDialog('event', { date: inputDay(d) }) }, 'Añadir'));
      }))),
    ];
  },
  clientes() {
    return [
      title('Clientes', main('Añadir cliente', clientDialog)),
      el('p', { className: 'lead' }, 'Cada ficha junta sus tareas, expedientes, citas, documentos, historial y cobros.'),
      table(['Cliente', 'Teléfono', 'Expedientes abiertos', 'Tareas pendientes', 'Por cobrar'], office().clients.slice().sort((a, b) => byName(a.name, b.name)).map((c) => {
        const tasks = state.tasks.filter((t) => t.client === c.name), late = tasks.filter(isLate).length;
        const owed = office().invoices.filter((i) => i.client === c.name && !i.paid);
        return [link(c.name, () => openClient(c.name)), c.phone, String(office().cases.filter((x) => x.client === c.name && x.phase !== 'Cerrado').length),
          late ? el('span', { className: 'late' }, `${tasks.length}, ${count(late, 'atrasada', 'atrasadas')}`) : String(tasks.length),
          el('span', { className: owed.some(isOverdue) ? 'late' : '' }, euros(sum(owed, (i) => i.amount)))];
      }), 'Todavía no hay clientes.'),
    ];
  },
  cliente() {
    const c = office().clients.find((x) => x.name === opened);
    if (!c) return officeViews.clientes();
    const of = (list) => list.filter((x) => x.client === c.name);
    const meetings = of(state.events).filter((e) => new Date(e.end) >= new Date());
    return [
      el('button', { className: 'link back', onclick: () => go('clientes') }, 'Todos los clientes'),
      title(c.name, button('Abrir expediente', () => caseDialog(c.name)), button('Apuntar en el historial', () => noteDialog(c.name)), main('Añadir cita o tarea', () => addDialog('task', { client: c.name }))),
      el('p', { className: 'lead' }, [c.contact, c.phone, c.email, c.address].filter(Boolean).join(', ') || 'Sin datos de contacto.'),
      el('div', { className: 'cols' },
        card('Tareas pendientes', null, null, officeTasks(of(state.tasks), workerOf)),
        card('Próximas citas', null, null, meetings.length ? el('ul', {}, meetings.map((e) => el('li', {}, el('div', {}, e.title), el('div', { className: 'sub' }, `${dayName(e.start)}, ${hour(e.start)}`)))) : empty('No hay citas.')),
        card('Documentos', null, null, docList(of(office().docs)))),
      el('h2', { className: 'section' }, 'Expedientes'), caseTable(of(office().cases), false),
      el('h2', { className: 'section' }, 'Cobros'), invoiceTable(of(office().invoices), false),
      el('h2', { className: 'section' }, 'Historial'), el('div', { className: 'panel' }, historyList(of(office().history))),
    ];
  },
  expedientes() {
    const open = office().cases.filter((c) => c.phase !== 'Cerrado').sort((a, b) => (a.deadline || '9').localeCompare(b.deadline || '9'));
    return [
      title('Expedientes', main('Abrir expediente', () => caseDialog())),
      el('p', { className: 'lead' }, `${count(open.length, 'expediente abierto', 'expedientes abiertos')}, primero el que antes vence.`),
      caseTable(open),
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
      el('div', { className: 'phases', role: 'group', 'aria-label': 'Fase del expediente' }, office().phases.map((p) => el('button', { 'aria-pressed': String(p === c.phase), onclick: () => p !== c.phase && run('movePhase', { id: c.id, phase: p }) }, p))),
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
      el('p', { className: 'lead' }, 'Aquí se siguen los cobros. Las facturas oficiales se siguen haciendo en MN Program.'),
      el('dl', { className: 'figures' }, figure('Por cobrar', owed), figure('Vencido', owed.filter(isOverdue), true), figure('Cobrado este mes', paid)),
      el('h2', { className: 'section' }, 'Facturas'), invoiceTable(office().invoices),
      el('h2', { className: 'section' }, 'Presupuestos'),
      table(['Presupuesto', 'Cliente', 'Concepto', 'Importe', 'Estado', ''], office().quotes.map((q) => [q.id, link(q.client, () => openClient(q.client)), q.concept, el('span', { className: 'num' }, euros(q.amount)), q.status,
        q.status === 'Enviado' ? button('Marcar aceptado', () => run('acceptQuote', { id: q.id })) : '']), 'No hay presupuestos.'),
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
    const q = $('#find').value.trim().toLowerCase();
    const has = (...v) => v.join(' ').toLowerCase().includes(q);
    const groups = [
      ['Clientes', office().clients.filter((c) => has(c.name, c.contact, c.phone, c.email)).map((c) => [c.name, c.phone, () => openClient(c.name)])],
      ['Expedientes', office().cases.filter((c) => has(c.id, c.title, c.client)).map((c) => [`${c.id}, ${c.title}`, c.client, () => openCase(c.id)])],
      ['Tareas', office().tasks.filter((t) => has(t.title, t.client)).map((t) => [t.title, `${workerOf(t)}, ${t.status.toLowerCase()}`, () => taskDialog(t)])],
      ['Citas', state.events.filter((e) => has(e.title, e.location)).map((e) => [e.title, `${dayName(e.start)}, ${hour(e.start)}`, () => openItem(e)])],
      ['Correos', state.mails.filter((m) => has(m.from, m.subject)).map((m) => [m.subject, m.from, () => openMail(m)])],
      ['Documentos', office().docs.filter((d) => has(d.name, d.client)).map((d) => [d.name, d.client, () => openClient(d.client)])],
      ['Facturas', office().invoices.filter((i) => has(i.id, i.client, i.concept)).map((i) => [`${i.id}, ${i.concept}`, i.client, () => go('cobros')])],
    ].filter(([, rows]) => rows.length);
    return [
      el('h1', {}, 'Buscar'), el('p', { className: 'lead' }, groups.length ? `Resultados para "${$('#find').value.trim()}".` : 'No hay nada que coincida.'),
      el('div', { className: 'cols' }, groups.map(([name, rows]) => card(name, String(rows.length), null, el('ul', {}, rows.map(([a, b, open]) => item(true, 'Abrir', open, {}, el('div', {}, a), el('div', { className: 'sub' }, b))))))),
    ];
  },
};
