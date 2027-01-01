// Oficina inventada para enseñar el panel antes de conectar nada.
// Se usa igual en el programa (modo ejemplo) y en la demo web, así que no depende de Node.
const PHASES = ['Inicio', 'En marcha', 'Revisión', 'Cerrado'];
const STATUSES = ['Por hacer', 'En curso', 'Esperando al cliente', 'Hecha'];
const DONE = STATUSES[3];

function demo(now = new Date()) {
  const at = (days, h = 0, m = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h, m).toISOString();
  const ago = (min) => new Date(now.getTime() - min * 60000).toISOString();
  const [J, A, B] = ['Jefe', 'Trabajador 1', 'Trabajador 2'];
  const [NORTE, PLAZA, SOL, RIOS] = ['Talleres Norte', 'Bar La Plaza', 'Comunidad Sol 14', 'Clínica Dental Ríos'];
  const event = (id, title, client, d, h, m, mins, location = '') => ({ id, title, client, location, allDay: false, start: at(d, h, m), end: at(d, h, m + mins) });
  const mail = (id, from, subject, mins) => ({ id, from, subject, date: ago(mins) });
  const task = (id, title, worker, client, caseId, d, status, priority, est, spent) => ({
    id, title, worker, client, caseId, due: d === null ? null : at(d), status: STATUSES[status], priority, est, spent, canComplete: true,
  });
  const client = (name, contact, n, address) => ({ name, contact, phone: `600 000 00${n}`, email: `cliente${n}@ejemplo.com`, address });
  const file = (id, title, clientName, owner, phase, opened, deadline) => ({ id, title, client: clientName, owner, phase: PHASES[phase], opened: at(opened), deadline: deadline === null ? null : at(deadline) });
  const doc = (name, clientName, caseId, d) => ({ name, client: clientName, caseId, date: at(d) });
  const log = (kind, text, clientName, caseId, who, d, h) => ({ kind, text, client: clientName, caseId, who, date: at(d, h) });
  const bill = (id, clientName, concept, amount, d, due, paid) => ({ id, client: clientName, concept, amount, date: at(d), due: at(due), paid: paid === null ? null : at(paid) });
  return {
    events: [
      event('e1', 'Visita a Talleres Norte', NORTE, 0, 9, 30, 60, 'Polígono Norte, nave 4'),
      event('e2', 'Llamada con la Comunidad Sol 14', SOL, 0, 12, 0, 30),
      event('e3', 'Reunión con los trabajadores', '', 0, 17, 0, 45, 'Oficina'),
      event('e4', 'Firma del presupuesto de Bar La Plaza', PLAZA, 1, 10, 0, 30, 'Oficina'),
      event('e5', 'Revisión con Clínica Dental Ríos', RIOS, 3, 11, 30, 60),
    ],
    mails: [
      mail('m1', NORTE, 'Cambio de hora para la visita', 12),
      mail('m2', PLAZA, 'Duda sobre el presupuesto', 47),
      mail('m3', 'Proveedor Martín', 'Factura del mes', 130),
      mail('m4', RIOS, 'Documentación que faltaba', 1500),
    ],
    workers: [J, A, B],
    clients: [
      client(NORTE, 'Persona de contacto 1', 1, 'Polígono Norte, nave 4'),
      client(PLAZA, 'Persona de contacto 2', 2, 'Plaza Mayor, 3'),
      client(SOL, 'Persona de contacto 3', 3, 'Calle del Sol, 14'),
      client(RIOS, 'Persona de contacto 4', 4, 'Avenida de los Ríos, 20'),
    ],
    cases: [
      file('EXP-014', 'Reforma de la nave', NORTE, A, 1, -40, 12),
      file('EXP-015', 'Apertura de la terraza', PLAZA, J, 0, -12, 5),
      file('EXP-011', 'Reclamación de cuotas', SOL, B, 2, -75, 2),
      file('EXP-016', 'Renovación de contratos', RIOS, B, 1, -20, 30),
      file('EXP-009', 'Revisión anual', NORTE, J, 3, -160, null),
    ],
    tasks: [
      task('t1', 'Revisar el presupuesto antes de la firma', J, PLAZA, 'EXP-015', 0, 1, 'Alta', 60, 25),
      task('t2', 'Llamar para confirmar la visita', J, NORTE, 'EXP-014', -1, 0, 'Alta', 15, 0),
      task('t3', 'Cerrar las facturas del mes', J, '', '', 4, 0, 'Normal', 120, 0),
      task('t4', 'Preparar la documentación de la comunidad', A, SOL, 'EXP-011', 0, 1, 'Alta', 180, 140),
      task('t5', 'Pedir el material a Proveedor Martín', A, NORTE, 'EXP-014', 2, 0, 'Normal', 30, 0),
      task('t6', 'Archivar los papeles recibidos', A, RIOS, 'EXP-016', null, 0, 'Baja', 45, 0),
      task('t7', 'Enviar el recordatorio de pago', B, SOL, 'EXP-011', -3, 0, 'Alta', 15, 0),
      task('t8', 'Actualizar los datos de contacto', B, RIOS, 'EXP-016', 1, 2, 'Normal', 30, 10),
      task('t9', 'Medir la nave', A, NORTE, 'EXP-014', -6, 3, 'Normal', 90, 110),
      task('t10', 'Recoger las actas', B, SOL, 'EXP-011', -10, 3, 'Normal', 60, 45),
    ],
    docs: [
      doc('Plano de la nave.pdf', NORTE, 'EXP-014', -30), doc('Contrato firmado.pdf', NORTE, 'EXP-014', -38),
      doc('Presupuesto terraza.docx', PLAZA, 'EXP-015', -4), doc('Actas de la junta.pdf', SOL, 'EXP-011', -10),
      doc('Contratos anteriores.zip', RIOS, 'EXP-016', -18),
    ],
    history: [
      log('Llamada', 'Piden cambiar la visita de hora.', NORTE, 'EXP-014', J, -1, 11),
      log('Correo', 'Enviado el presupuesto de la terraza.', PLAZA, 'EXP-015', J, -4, 10),
      log('WhatsApp', 'Confirman que firman mañana.', PLAZA, 'EXP-015', J, -1, 18),
      log('Nota', 'Dos vecinos siguen sin pagar.', SOL, 'EXP-011', B, -3, 13),
      log('Correo', 'Recibida parte de la documentación.', RIOS, 'EXP-016', B, -2, 9),
    ],
    invoices: [
      bill('F-031', NORTE, 'Reforma de la nave, primer pago', 1850, -45, -15, null),
      bill('F-032', SOL, 'Gestión de la reclamación', 420, -20, 10, null),
      bill('F-033', RIOS, 'Renovación de contratos', 680, -12, 18, null),
      bill('F-030', NORTE, 'Revisión anual', 540, -60, -30, 0),
    ],
    quotes: [
      { id: 'P-018', client: PLAZA, concept: 'Apertura de la terraza', amount: 1200, date: at(-4), status: 'Enviado' },
      { id: 'P-017', client: RIOS, concept: 'Renovación de contratos', amount: 680, date: at(-22), status: 'Aceptado' },
    ],
    shifts: {
      [J]: [{ type: 'in', at: ago(200) }],
      [A]: [{ type: 'in', at: ago(215) }, { type: 'pause', at: ago(20) }],
      [B]: [],
    },
    week: { [J]: 1980, [A]: 1920, [B]: 1905 }, // minutos de los días anteriores
    timer: null,
  };
}

const text = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const must = (v, message) => { const t = text(v); if (!t) throw new Error(message); return t; };
const dayIso = (v) => (/^\d{4}-\d\d-\d\d$/.test(v || '') ? new Date(`${v}T00:00`).toISOString() : null);
const minutesSince = (iso, now) => Math.max(0, Math.round((now - new Date(iso)) / 60000));

/** Minutos trabajados hoy, sin contar las pausas. */
function worked(shift, now = new Date()) {
  let total = 0, since = null;
  for (const s of shift) {
    if (s.type === 'in') since = s.at;
    else if (since) { total += minutesSince(since, new Date(s.at)); since = null; }
  }
  return total + (since ? minutesSince(since, now) : 0);
}

function stopTimer(data, now) {
  if (!data.timer) return;
  const t = data.tasks.find((x) => x.id === data.timer.taskId);
  if (t) t.spent += minutesSince(data.timer.since, now);
  data.timer = null;
}

/** Cambia la oficina de ejemplo. Devuelve el mensaje que se enseña. */
function act(data, action, p = {}, now = new Date()) {
  const find = (list, id) => { const x = list.find((i) => i.id === id); if (!x) throw new Error('Eso ya no existe.'); return x; };
  const note = (kind, content, client, caseId = '', who = data.workers[0]) => client && data.history.push({ kind, text: content, client, caseId, who, date: now.toISOString() });
  const known = (v, list, message) => { if (!list.includes(v)) throw new Error(message); return v; };
  const newId = () => `n${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`;
  const ensureClient = (name) => {
    if (name && !data.clients.some((c) => c.name === name)) data.clients.push({ name, contact: '', phone: '', email: '', address: '' });
    return name;
  };
  // Un expediente solo se enlaza si es del mismo cliente.
  const caseOf = (id, client) => (data.cases.some((c) => c.id === id && c.client === client) ? id : '');
  const actions = {
    addEvent() {
      const title = must(p.title, 'Escribe qué hay que apuntar.');
      const start = new Date(`${p.date}T${p.time}`);
      if (Number.isNaN(+start)) throw new Error('Elige el día y la hora.');
      const client = ensureClient(text(p.client));
      data.events.push({ id: newId(), title, client, location: text(p.location), allDay: false, start: start.toISOString(), end: new Date(+start + (Number(p.minutes) || 60) * 60000).toISOString() });
      data.events.sort((a, b) => a.start.localeCompare(b.start));
      note('Cita', title, client);
      return 'Cita apuntada.';
    },
    addTask() {
      const title = must(p.title, 'Escribe qué hay que apuntar.');
      const client = ensureClient(text(p.client));
      data.tasks.push({ id: newId(), title, worker: text(p.worker), client, caseId: caseOf(p.caseId, client), due: dayIso(p.date), status: STATUSES[0], priority: 'Normal', est: 0, spent: 0, canComplete: true });
      return 'Tarea apuntada.';
    },
    saveTask() {
      const t = find(data.tasks, p.id);
      const title = must(p.title, 'Escribe la tarea.');
      const status = known(p.status, STATUSES, 'Ese estado no existe.');
      const client = ensureClient(text(p.client));
      Object.assign(t, { title, worker: text(p.worker), client, caseId: caseOf(p.caseId, client), due: dayIso(p.date), priority: text(p.priority), est: Math.max(0, Math.round(Number(p.est) || 0)) });
      actions.moveTask({ id: p.id, status });
      return 'Tarea guardada.';
    },
    moveTask(q = p) {
      const t = find(data.tasks, q.id);
      known(q.status, STATUSES, 'Ese estado no existe.');
      if (t.status === q.status) return '';
      if (q.status === DONE) {
        if (data.timer?.taskId === t.id) stopTimer(data, now);
        note('Tarea', `Hecha: ${t.title}`, t.client, t.caseId, t.worker || undefined);
      }
      t.status = q.status;
      return q.status === DONE ? 'Tarea hecha.' : `Ahora está en "${q.status}".`;
    },
    timer() {
      const was = data.timer?.taskId;
      stopTimer(data, now);
      if (was === p.id) return 'Tiempo guardado en la tarea.';
      const t = find(data.tasks, p.id);
      data.timer = { taskId: t.id, since: now.toISOString() };
      if (t.status !== STATUSES[1]) t.status = STATUSES[1];
      return 'Contando el tiempo de esta tarea.';
    },
    addClient() {
      const name = must(p.name, 'Escribe el nombre del cliente.');
      if (data.clients.some((c) => c.name.toLowerCase() === name.toLowerCase())) throw new Error('Ya hay un cliente con ese nombre.');
      data.clients.push({ name, contact: text(p.contact), phone: text(p.phone), email: text(p.email), address: text(p.address) });
      return 'Cliente añadido.';
    },
    addCase() {
      const title = must(p.title, 'Escribe de qué trata el expediente.');
      const client = ensureClient(must(p.client, 'Elige el cliente.'));
      const last = Math.max(0, ...data.cases.map((c) => Number(c.id.split('-')[1])));
      const id = `EXP-${String(last + 1).padStart(3, '0')}`;
      data.cases.push({ id, title, client, owner: text(p.owner), phase: PHASES[0], opened: now.toISOString(), deadline: dayIso(p.date) });
      note('Nota', `Abierto el expediente ${id}: ${title}`, client, id);
      return `Expediente ${id} abierto.`;
    },
    movePhase() {
      const c = find(data.cases, p.id);
      c.phase = known(p.phase, PHASES, 'Esa fase no existe.');
      note('Nota', `El expediente pasa a "${c.phase}".`, c.client, c.id);
      return `Expediente en "${c.phase}".`;
    },
    addNote() {
      note(known(p.kind, ['Nota', 'Llamada', 'Correo', 'WhatsApp'], 'Elige el tipo.'), must(p.text, 'Escribe qué ha pasado.'), must(p.client, 'Falta el cliente.'), text(p.caseId), text(p.who) || undefined);
      return 'Guardado en el historial.';
    },
    payInvoice() {
      const i = find(data.invoices, p.id);
      i.paid = now.toISOString();
      note('Cobro', `Cobrada la factura ${i.id}.`, i.client);
      return `Factura ${i.id} cobrada.`;
    },
    acceptQuote() {
      const q = find(data.quotes, p.id);
      q.status = 'Aceptado';
      note('Nota', `Aceptado el presupuesto ${q.id}.`, q.client);
      return `Presupuesto ${q.id} aceptado.`;
    },
    clock() {
      const shift = data.shifts[known(p.worker, data.workers, 'Esa persona no está en la oficina.')];
      const last = shift.at(-1)?.type;
      const allowed = last === 'in' ? ['pause', 'out'] : last === 'pause' ? ['in', 'out'] : ['in'];
      known(p.type, allowed, 'Ese fichaje no toca ahora.');
      shift.push({ type: p.type, at: now.toISOString() });
      return { in: 'Entrada fichada.', pause: 'En pausa.', out: 'Salida fichada.' }[p.type];
    },
  };
  if (!Object.hasOwn(actions, action)) throw new Error('Esa acción no existe.');
  return actions[action]();
}

/** Lo que recibe la interfaz: `tasks` son las pendientes y `office`, todo lo demás. */
function view(data) {
  const { events, mails, ...office } = data;
  return { events, mails, tasks: data.tasks.filter((t) => t.status !== DONE), office: { ...office, phases: PHASES, statuses: STATUSES } };
}
module.exports = { demo, act, view, worked };
