// Calendario publicado como enlace iCal (Google Calendar, Outlook.com, iCloud...).
const ICAL = require('ical.js');
const MAX_OCCURRENCES = 20000;

function toIso(time) {
  // Un día completo no tiene zona horaria: se ancla a la medianoche de este ordenador.
  if (time.isDate) return new Date(time.year, time.month - 1, time.day).toISOString();
  return time.toJSDate().toISOString();
}

function parseIcs(text, from, to) {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(tz);
  const all = root.getAllSubcomponents('vevent').map((c) => new ICAL.Event(c));
  const masters = all.filter((e) => !e.isRecurrenceException());
  const byUid = new Map(masters.map((e) => [e.uid, e]));
  for (const ex of all) {
    if (!ex.isRecurrenceException()) continue;
    const master = byUid.get(ex.uid);
    if (master) master.relateException(ex); else masters.push(ex);
  }

  const out = [];
  // `occurrence` dice qué repetición es: en hora UTC, o solo el día si dura el día entero.
  const key = (t) => (t.isDate ? t.toString() : toIso(t));
  const add = (item, start, end, id, occurrence = null) => {
    if (String(item.component.getFirstPropertyValue('status')).toUpperCase() === 'CANCELLED') return;
    const s = toIso(start);
    const e = end ? toIso(end) : s;
    const overlaps = new Date(s) < to && (new Date(e) > from || (s === e && new Date(s) >= from));
    if (!overlaps) return;
    out.push({ id, title: item.summary || 'Sin título', location: item.location || '', description: item.description || '', allDay: start.isDate, start: s, end: e, uid: item.uid, occurrence, recurring: !!occurrence || item.isRecurrenceException() });
  };

  for (const event of masters) {
    if (!event.startDate) continue;
    if (!event.isRecurring()) { add(event, event.startDate, event.endDate, event.uid); continue; }
    const it = event.iterator();
    let next;
    for (let i = 0; i < MAX_OCCURRENCES && (next = it.next()); i++) {
      if (new Date(toIso(next)) >= to) break;
      const d = event.getOccurrenceDetails(next);
      add(d.item, d.startDate, d.endDate, `${event.uid}#${next.toString()}`, key(next));
    }
    // Una cita repetida que se adelantó desde más allá del rango también cuenta.
    for (const ex of Object.values(event.exceptions)) {
      if (new Date(toIso(ex.recurrenceId)) >= to) add(ex, ex.startDate, ex.endDate, `${event.uid}#${ex.recurrenceId}`, key(ex.recurrenceId));
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

async function fetchIcs(url, from, to, fetchImpl = fetch) {
  const res = await fetchImpl(url.trim().replace(/^webcal:/i, 'https:'), { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`El calendario respondió con el error ${res.status}. Revisa el enlace.`);
  const text = await res.text();
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('Ese enlace no es un calendario iCal. Tiene que acabar normalmente en .ics');
  return parseIcs(text, from, to);
}
module.exports = { parseIcs, fetchIcs };
