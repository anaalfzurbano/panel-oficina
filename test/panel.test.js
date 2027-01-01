const test = require('node:test');
const assert = require('node:assert');
const { newMails, dueReminders } = require('../src/model');
const { parseIcs, fetchIcs } = require('../src/sources/ics');
const { parseOutput } = require('../src/sources/outlook');

const ics = (body) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:x\r\nBEGIN:VTIMEZONE\r\nTZID:Europe/Madrid\r\nBEGIN:DAYLIGHT\r\nTZOFFSETFROM:+0100\r\nTZOFFSETTO:+0200\r\nTZNAME:CEST\r\nDTSTART:19700329T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU\r\nEND:DAYLIGHT\r\nBEGIN:STANDARD\r\nTZOFFSETFROM:+0200\r\nTZOFFSETTO:+0100\r\nTZNAME:CET\r\nDTSTART:19701025T030000\r\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\n${body.trim().split('\n').join('\r\n')}\r\nEND:VCALENDAR\r\n`;
const from = new Date('2027-01-04T00:00:00Z'), to = new Date('2027-01-18T00:00:00Z');

test('la primera consulta no avisa y las siguientes solo de lo nuevo', () => {
  assert.deepEqual(newMails(null, [{ id: 'a' }]), []);
  assert.deepEqual(newMails(new Set(['a']), [{ id: 'a' }, { id: 'b' }]), [{ id: 'b' }]);
});

test('avisa de citas cercanas una vez, no de las de día completo', () => {
  const now = new Date('2027-01-04T09:00:00Z');
  const e = (id, start, allDay = false) => ({ id, start, allDay });
  const events = [e('cerca', '2027-01-04T09:10:00Z'), e('lejos', '2027-01-04T10:00:00Z'), e('pasada', '2027-01-04T08:59:00Z'), e('dia', '2027-01-04T09:05:00Z', true)];
  assert.deepEqual(dueReminders(events, now, 15, new Set()).map((x) => x.id), ['cerca']);
  assert.deepEqual(dueReminders(events, now, 15, new Set(['cerca'])), []);
});

test('calendario: cita repetida con cambio, excluida y cancelada, en hora de Madrid', () => {
  const out = parseIcs(ics(`BEGIN:VEVENT
UID:r
SUMMARY:Semanal
DTSTART;TZID=Europe/Madrid:20260706T100000
DTEND;TZID=Europe/Madrid:20260706T110000
RRULE:FREQ=WEEKLY;BYDAY=MO,WE
EXDATE;TZID=Europe/Madrid:20270106T100000
END:VEVENT
BEGIN:VEVENT
UID:r
RECURRENCE-ID;TZID=Europe/Madrid:20270111T100000
SUMMARY:Movida
DTSTART;TZID=Europe/Madrid:20270112T160000
DTEND;TZID=Europe/Madrid:20270112T170000
END:VEVENT
BEGIN:VEVENT
UID:c
STATUS:CANCELLED
SUMMARY:No
DTSTART:20270105T100000Z
DTEND:20270105T110000Z
END:VEVENT`), from, to);
  assert.deepEqual(out.map((e) => [e.title, e.start]), [
    ['Semanal', '2027-01-04T09:00:00.000Z'],
    ['Movida', '2027-01-12T15:00:00.000Z'],
    ['Semanal', '2027-01-13T09:00:00.000Z'],
  ]);
});

test('calendario: día completo sin desplazarse y citas fuera de rango', () => {
  const out = parseIcs(ics(`BEGIN:VEVENT
UID:d
SUMMARY:Festivo
DTSTART;VALUE=DATE:20270106
DTEND;VALUE=DATE:20270107
END:VEVENT
BEGIN:VEVENT
UID:v
SUMMARY:Vieja
DTSTART:20260101T100000Z
DTEND:20260101T110000Z
END:VEVENT`), from, to);
  assert.equal(out.length, 1);
  assert.equal(out[0].allDay, true);
  assert.equal(new Date(out[0].start).getDate(), 6);
});

test('calendario: un enlace que no es iCal da un error claro', async () => {
  await assert.rejects(fetchIcs('webcal://x/y', from, to, async (u) => { assert.equal(u, 'https://x/y'); return new Response('<html>'); }), /no es un calendario/);
});

test('Outlook: acepta un solo elemento y avisa si falta', () => {
  assert.equal(parseOutput('\uFEFF{"mails":{"id":"A","subject":""},"events":[],"tasks":null}\r\n').mails[0].subject, '(Sin asunto)');
  assert.throws(() => parseOutput('{"error":"no-outlook"}'), /Outlook clásico/);
});
