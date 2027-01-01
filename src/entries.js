// Citas y tareas que se escriben en el calendario.
// Una tarea es una cita de día completo que empieza por "Tarea:"; al hacerla pasa a "Hecha:".
const ICAL = require('ical.js');

const TASK = /^\s*tarea:\s*/i;
const DONE = /^\s*hecha:\s*/i;
const plain = (html) => html.replace(/<br\s*\/?>|<\/(p|div)>/gi, '\n').replace(/<[^>]+>/g, '');
const line = (text, label) => (plain(text).match(new RegExp(`^${label}:[ \\t]*(.+)$`, 'mi')) || [])[1]?.trim() || '';

function splitEntries(entries, now, daysAhead) {
  const from = new Date(now); from.setHours(0, 0, 0, 0);
  const to = new Date(from); to.setDate(to.getDate() + daysAhead);
  const events = [], tasks = [];
  for (const e of entries) {
    if (DONE.test(e.title)) continue;
    if (TASK.test(e.title)) {
      tasks.push({ id: e.id, title: e.title.replace(TASK, '') || 'Sin título', due: e.start, worker: line(e.description, 'Trabajador'), client: line(e.description, 'Cliente'), canComplete: !!e.source && !e.recurring, url: e.url });
    } else if (new Date(e.start) < to && (new Date(e.end) > from || new Date(e.start) >= from)) events.push(e);
  }
  return { events, tasks };
}

/** Valida lo escrito en el formulario. Las horas son las de este ordenador. */
function readForm(input) {
  const str = (v, max = 300) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
  const title = str(input.title);
  if (!title) throw new Error('Escribe qué hay que apuntar.');
  const [, y, m, d] = (/^(\d{4})-(\d\d)-(\d\d)$/.exec(input.date) || []).map(Number);
  if (!y) throw new Error('Elige el día.');
  if (input.kind === 'task') {
    const description = [input.client && `Cliente: ${str(input.client)}`, input.worker && `Trabajador: ${str(input.worker)}`].filter(Boolean).join('\n');
    return { title: `Tarea: ${title}`, allDay: true, start: new Date(y, m - 1, d), end: new Date(y, m - 1, d + 1), description, location: '' };
  }
  const [, h, min] = (/^(\d\d):(\d\d)$/.exec(input.time) || []).map(Number);
  if (h === undefined) throw new Error('Elige la hora.');
  const minutes = Math.min(Math.max(Number(input.minutes) || 60, 5), 1440);
  const start = new Date(y, m - 1, d, h, min);
  return { title, allDay: false, start, end: new Date(start.getTime() + minutes * 60000), description: '', location: str(input.location) };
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

function markDone(ics) {
  const root = new ICAL.Component(ICAL.parse(ics));
  const ev = root.getFirstSubcomponent('vevent');
  ev.updatePropertyWithValue('summary', `Hecha: ${String(ev.getFirstPropertyValue('summary')).replace(TASK, '')}`);
  ev.updatePropertyWithValue('dtstamp', icalTime(new Date()));
  ev.updatePropertyWithValue('sequence', (Number(ev.getFirstPropertyValue('sequence')) || 0) + 1);
  return `${root.toString()}\r\n`;
}
module.exports = { splitEntries, readForm, toIcs, markDone };
