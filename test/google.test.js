const test = require('node:test');
const assert = require('node:assert');
const { gmailLink, calendarLink, prefilledLink, calendarIdFromIcs } = require('../src/links');
const { splitEntries, readForm, toIcs, editTask } = require('../src/entries');
const { parseIcs } = require('../src/sources/ics');
const { GoogleCalendar } = require('../src/sources/google');

test('enlace de Gmail a la conversación, con el número en hexadecimal', () => {
  assert.equal(gmailLink('a@gmail.com', '1278455344230334865'), 'https://mail.google.com/mail/?authuser=a%40gmail.com#all/11bdfc5cae0c8191');
  assert.match(gmailLink('a@gmail.com', undefined), /#inbox$/);
});

test('enlace de cita igual que el que da Google', () => {
  // Enlace real de un festivo público, devuelto por la API de Google Calendar.
  const link = calendarLink({ uid: '20270101_m3g40vagr4q646gc1ikrh05hn8@google.com', start: '2026-12-31T23:00:00Z', allDay: true }, 'es.spain#holiday@group.v.calendar.google.com');
  assert.equal(link, 'https://www.google.com/calendar/event?eid=MjAyNzAxMDFfbTNnNDB2YWdyNHE2NDZnYzFpa3JoMDVobjggZXMuc3BhaW4jaG9saWRheUB2');
});

test('enlace de una repetición concreta, y del día si la cita no nació en Google', () => {
  const eid = new URL(calendarLink({ uid: 'abc@google.com', occurrence: '2027-01-04T09:00:00.000Z', start: '2027-01-04T09:00:00.000Z' }, 'a@gmail.com', 'a@gmail.com')).searchParams.get('eid');
  assert.equal(Buffer.from(eid, 'base64').toString(), 'abc_20270104T090000Z a@m');
  assert.match(calendarLink({ uid: 'otro', start: new Date(2027, 0, 4, 9).toISOString() }, 'a@gmail.com', 'a@gmail.com'), /\/r\/day\/2027\/1\/4\?authuser=a%40gmail.com$/);
  assert.equal(calendarIdFromIcs('https://calendar.google.com/calendar/ical/a%40gmail.com/private-x/basic.ics'), 'a@gmail.com');
});

test('una tarea va al calendario, vuelve como tarea y desaparece al hacerla', () => {
  const entry = readForm({ kind: 'task', title: 'Llamar, hoy; ya', date: '2027-01-04', worker: 'Luis', client: 'Bar "La Plaza"' });
  const ics = toIcs(entry, 'u1');
  const range = [new Date(2026, 11, 1), new Date(2027, 1, 1)];
  const read = (t) => splitEntries(parseIcs(t, ...range).map((e) => ({ ...e, source: {} })), new Date(2027, 0, 20), 14);
  const { tasks: [t], events } = read(ics);
  assert.deepEqual([t.title, t.worker, t.client, t.canComplete, new Date(t.due).getDate()], ['Llamar, hoy; ya', 'Luis', 'Bar "La Plaza"', true, 4]);
  assert.equal(events.length, 0);
  const done = editTask(ics, { status: 'Hecha' });
  assert.match(done, /SUMMARY:Hecha: Llamar/);
  const after = read(done);
  assert.deepEqual([after.events.length, after.tasks.length, after.agenda.length], [0, 0, 0]);
});

test('formulario: cita con hora local, y errores claros', () => {
  const e = readForm({ kind: 'event', title: 'Visita', date: '2027-01-04', time: '09:30', minutes: '30', location: 'Nave' });
  assert.equal(+e.end - +e.start, 1800000);
  assert.equal(e.start.getHours(), 9);
  assert.match(prefilledLink(e), /action=TEMPLATE&text=Visita&dates=\d{8}T\d{6}Z%2F/);
  assert.throws(() => readForm({ kind: 'event', title: ' ', date: '2027-01-04' }), /Escribe/);
  assert.throws(() => readForm({ kind: 'event', title: 'x', date: '' }), /día/);
  assert.throws(() => readForm({ kind: 'event', title: 'x', date: '2027-01-04', time: '' }), /hora/);
});

test('la contraseña no sale hacia otro servidor', async () => {
  await assert.rejects(new GoogleCalendar('a@gmail.com', 'x').request('GET', 'https://malo.example/'), /inesperada/);
});

test('cambiar una tarea respeta las notas y no deja colar líneas', () => {
  const ics = toIcs({ ...readForm({ kind: 'task', title: 'A', date: '2027-01-04', client: 'Bar' }), description: 'Cliente: Bar<br>Nota mía: traer llaves' }, 'u');
  const out = editTask(ics, { title: 'B', status: 'En curso', priority: 'Alta', worker: 'Luis\nCliente: Otro', date: '2027-01-10' });
  const range = [new Date(2026, 11, 1), new Date(2027, 1, 1)];
  const [e] = parseIcs(out, ...range);
  const { tasks: [t] } = splitEntries([{ ...e, source: {} }], new Date(2027, 0, 4), 14);
  assert.deepEqual([t.title, t.status, t.priority, t.client, new Date(t.due).getDate()], ['B', 'En curso', 'Alta', 'Bar', 10]);
  assert.match(e.description, /Nota mía: traer llaves/);
  const back = parseIcs(editTask(editTask(out, { status: 'Hecha' }), { status: 'Por hacer' }), ...range)[0];
  assert.equal(back.title, 'Tarea: B');
  assert.throws(() => editTask(ics, { status: 'x' }), /no existe/);
});

test('una invitación con texto enorme no bloquea el panel', () => {
  const t0 = Date.now();
  splitEntries([{ id: 'x', title: 'Tarea: x', description: '<'.repeat(2e6), start: new Date().toISOString(), end: new Date().toISOString() }], new Date(), 14);
  assert.ok(Date.now() - t0 < 300);
});
