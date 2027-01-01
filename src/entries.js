// Citas y tareas que se escriben en el calendario.
// Una tarea es una cita de día completo que empieza por "Tarea:"; al hacerla pasa a "Hecha:".
const ICAL = require('ical.js');

const TASK = /^\s*tarea:\s*/i;
const DONE = /^\s*hecha:\s*/i;
const STATUSES = ['Por hacer', 'En curso', 'Esperando al cliente', 'Hecha'];
const PRIORITIES = ['Alta', 'Normal', 'Baja'];
const LABELS = { client: 'Cliente', worker: 'Trabajador', status: 'Estado', priority: 'Prioridad' };
// Cualquiera puede mandar una invitación con un texto enorme: solo se mira el principio.
const plain = (html) => html.slice(0, 5000).replace(/<br\s*\/?>|<\/(p|div)>/gi, '\n').replace(/<[^<>]{1,500}>/g, '');
const line = (text, label) => (plain(text).match(new RegExp(`^${label}:[ \\t]*(.+)$`, 'mi')) || [])[1]?.trim() || '';
const oneOf = (v, list, other) => (list.includes(v) ? v : other);
const clip = (v, max = 300) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);

function splitEntries(entries, now, daysAhead) {
  const from = new Date(now); from.setHours(0, 0, 0, 0);
  const to = new Date(from); to.setDate(to.getDate() + daysAhead);
  const recent = new Date(from); recent.setDate(recent.getDate() - 14);
  const events = [], agenda = [], tasks = [], done = [];
  for (const e of entries) {
    const finished = DONE.test(e.title);
    if (finished || TASK.test(e.title)) {
      const task = {
        id: e.id, title: e.title.replace(finished ? DONE : TASK, '') || 'Sin título', due: e.start, url: e.url,
        worker: line(e.description, 'Trabajador'), client: line(e.description, 'Cliente'),
        status: finished ? 'Hecha' : oneOf(line(e.description, 'Estado'), STATUSES.slice(0, 3), 'Por hacer'),
        priority: oneOf(line(e.description, 'Prioridad'), PRIORITIES, 'Normal'), canComplete: !!e.source && !e.recurring,
      };
      if (!finished) tasks.push(task); else if (new Date(e.start) >= recent) done.push(task);
      continue;
    }
    const event = { ...e, client: line(e.description, 'Cliente') };
    agenda.push(event);
    if (new Date(e.start) < to && (new Date(e.end) > from || new Date(e.start) >= from)) events.push(event);
  }
  return { events, agenda, tasks, done };
}

/** Cambia las líneas "Cliente: ..." de la descripción y respeta lo demás que haya escrito. */
function describe(text, values) {
  const rest = plain(text).split('\n').filter((l) => !Object.values(LABELS).some((label) => l.toLowerCase().startsWith(`${label.toLowerCase()}:`)));
  const lines = Object.entries(LABELS).filter(([k]) => values[k]).map(([k, label]) => `${label}: ${clip(values[k])}`);
  return [...lines, ...rest].join('\n').trim();
}

/** Valida lo escrito en el formulario. Las horas son las de este ordenador. */
function readForm(input) {
  const title = clip(input.title);
  if (!title) throw new Error('Escribe qué hay que apuntar.');
  const [, y, m, d] = (/^(\d{4})-(\d\d)-(\d\d)$/.exec(input.date) || []).map(Number);
  if (!y) throw new Error('Elige el día.');
  if (input.kind === 'task') {
    const description = describe('', { client: input.client, worker: input.worker });
    return { title: `Tarea: ${title}`, allDay: true, start: new Date(y, m - 1, d), end: new Date(y, m - 1, d + 1), description, location: '' };
  }
  const [, h, min] = (/^(\d\d):(\d\d)$/.exec(input.time) || []).map(Number);
  if (h === undefined) throw new Error('Elige la hora.');
  const minutes = Math.min(Math.max(Number(input.minutes) || 60, 5), 1440);
  const start = new Date(y, m - 1, d, h, min);
  return { title, allDay: false, start, end: new Date(start.getTime() + minutes * 60000), description: describe('', { client: input.client }), location: clip(input.location) };
}

const icalTime = (date, allDay) => {
  if (!allDay) return ICAL.Time.fromJSDate(date, true);
  return new ICAL.Time({ year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(), isDate: true });
};

function toIcs(entry, uid) {
  const root = new ICAL.Component(['vcalendar', [], []]);
  root.addPropertyWithValue('version', '2.0');
  root.addPropertyWithValue('prodid', '-//Panel de Oficina//ES');
  const ev = new ICAL.Component('vevent');
  ev.addPropertyWithValue('uid', uid);
  ev.addPropertyWithValue('dtstamp', icalTime(new Date()));
  ev.addPropertyWithValue('dtstart', icalTime(entry.start, entry.allDay));
  ev.addPropertyWithValue('dtend', icalTime(entry.end, entry.allDay));
  ev.addPropertyWithValue('summary', entry.title);
  if (entry.description) ev.addPropertyWithValue('description', entry.description);
  if (entry.location) ev.addPropertyWithValue('location', entry.location);
  root.addSubcomponent(ev);
  return `${root.toString()}\r\n`;
}

/** Aplica cambios a una tarea del calendario: { title, status, priority, worker, client, date }. */
function editTask(ics, changes) {
  const root = new ICAL.Component(ICAL.parse(ics));
  const ev = root.getFirstSubcomponent('vevent');
  const get = (name) => String(ev.getFirstPropertyValue(name) ?? '');
  const finished = DONE.test(get('summary'));
  const old = get('description');
  const now = {
    title: get('summary').replace(finished ? DONE : TASK, ''), status: finished ? 'Hecha' : line(old, 'Estado') || 'Por hacer',
    priority: line(old, 'Prioridad'), worker: line(old, 'Trabajador'), client: line(old, 'Cliente'),
  };
  const next = { ...now, ...Object.fromEntries(Object.entries(changes).filter(([k]) => k in now).map(([k, v]) => [k, clip(v)])) };
  if (!next.title) throw new Error('Escribe la tarea.');
  if (!STATUSES.includes(next.status)) throw new Error('Ese estado no existe.');
  ev.updatePropertyWithValue('summary', `${next.status === 'Hecha' ? 'Hecha' : 'Tarea'}: ${next.title}`);
  const description = describe(old, { ...next, status: ['Por hacer', 'Hecha'].includes(next.status) ? '' : next.status, priority: next.priority === 'Normal' ? '' : next.priority });
  if (description) ev.updatePropertyWithValue('description', description); else ev.removeAllProperties('description');
  if (changes.date) {
    const entry = readForm({ kind: 'task', title: 'x', date: changes.date });
    for (const name of ['dtstart', 'dtend', 'duration']) ev.removeAllProperties(name);
    ev.addPropertyWithValue('dtstart', icalTime(entry.start, true));
    ev.addPropertyWithValue('dtend', icalTime(entry.end, true));
  }
  ev.updatePropertyWithValue('dtstamp', icalTime(new Date()));
  ev.updatePropertyWithValue('sequence', (Number(ev.getFirstPropertyValue('sequence')) || 0) + 1);
  return `${root.toString()}\r\n`;
}
module.exports = { splitEntries, readForm, toIcs, editTask };
