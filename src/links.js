// Direcciones que abren un correo o una cita concretos en Google.
const stamp = (iso) => iso.replace(/[-:]|\.\d+/g, '');

function gmailLink(user, threadId) {
  const box = `https://mail.google.com/mail/?authuser=${encodeURIComponent(user)}`;
  return /^\d+$/.test(threadId || '') ? `${box}#all/${BigInt(threadId).toString(16)}` : `${box}#inbox`;
}

// Google abrevia el dominio del calendario dentro del enlace de cada cita.
const shortId = (id) => id.replace(/@gmail\.com$/, '@m').replace(/@group\.calendar\.google\.com$/, '@g').replace(/@group\.v\.calendar\.google\.com$/, '@v');

function calendarLink(event, calendarId, user) {
  const who = user ? `authuser=${encodeURIComponent(user)}` : '';
  const google = /^([^@]+)@google\.com$/.exec(event.uid || '');
  if (google && calendarId) {
    let id = google[1];
    if (event.occurrence) id += `_${event.allDay ? event.occurrence.replace(/-/g, '') : stamp(event.occurrence)}`;
    const eid = Buffer.from(`${id} ${shortId(calendarId)}`).toString('base64').replace(/=+$/, '');
    return `https://www.google.com/calendar/event?eid=${encodeURIComponent(eid)}${who && `&${who}`}`;
  }
  // Las citas creadas fuera de Google no tienen enlace propio: se abre su día.
  const d = new Date(event.start);
  return `https://calendar.google.com/calendar/r/day/${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}${who && `?${who}`}`;
}

/** Google Calendar con la cita ya escrita, a falta de pulsar Guardar. */
function prefilledLink(entry, user) {
  const pad = (n) => String(n).padStart(2, '0');
  const day = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const f = entry.allDay ? day : (d) => stamp(d.toISOString());
  const q = new URLSearchParams({ action: 'TEMPLATE', text: entry.title, dates: `${f(entry.start)}/${f(entry.end)}`, details: entry.description, location: entry.location });
  if (user) q.set('authuser', user);
  return `https://calendar.google.com/calendar/render?${q}`;
}

/** El enlace secreto de Google lleva dentro el nombre del calendario. */
function calendarIdFromIcs(url) {
  const m = /^(?:https|webcal):\/\/(?:www|calendar)\.google\.com\/calendar\/ical\/([^/]+)\//i.exec(url);
  return m ? decodeURIComponent(m[1]) : '';
}
module.exports = { gmailLink, calendarLink, prefilledLink, calendarIdFromIcs };
