// Google Calendar por CalDAV con la misma contraseña de aplicación que usa Gmail.
// Es la dirección antigua de Google: la nueva solo admite OAuth con un proyecto propio en Google Cloud.
const { XMLParser } = require('fast-xml-parser');
const { parseIcs, readText } = require('./ics');

const BASE = 'https://www.google.com';
const TIMEOUT = 20000;
const xml = new XMLParser({ removeNSPrefix: true, ignoreAttributes: true, parseTagValue: false, htmlEntities: true });
const list = (v) => (v === undefined || v === '' ? [] : Array.isArray(v) ? v : [v]);

class GoogleCalendar {
  constructor(user, password, base = BASE, root = `/calendar/dav/${encodeURIComponent(user).replace('%40', '@')}`) {
    this.user = user; this.base = base; this.root = root;
    this.auth = `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
  }

  async request(method, href, { body, headers = {}, ok = [200, 201, 204, 207] } = {}) {
    const url = new URL(href, this.base);
    // La contraseña solo viaja al servidor configurado.
    if (url.origin !== new URL(this.base).origin) throw new Error('Google ha respondido con una dirección inesperada.');
    let res;
    try {
      res = await fetch(url, { method, body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT), headers: { Authorization: this.auth, ...headers } });
    } catch { throw new Error('No se puede conectar con Google Calendar. Revisa internet.'); }
    if (ok.includes(res.status)) return res;
    const err = new Error({
      401: 'Google Calendar no ha aceptado la cuenta. Revisa la dirección y la contraseña de aplicación.',
      403: 'Google no deja apuntar cosas en ese calendario.',
      412: 'Esa cita ha cambiado en Google Calendar. Ya está actualizada, prueba otra vez.',
    }[res.status] || `Google Calendar ha respondido con el error ${res.status}.`);
    err.status = res.status;
    throw err;
  }

  async multistatus(method, href, depth, body) {
    const res = await this.request(method, href, { body, headers: { Depth: String(depth), 'Content-Type': 'application/xml; charset=utf-8' } });
    return list(xml.parse(await readText(res, 60 * 1024 * 1024)).multistatus?.response).map((r) => ({
      href: String(r.href),
      prop: Object.assign({}, ...list(r.propstat).filter((p) => / 200 /.test(`${p.status} `)).map((p) => p.prop)),
    }));
  }

  /** Todos los calendarios de la cuenta; si Google no los enumera, solo el principal. */
  async calendars() {
    const main = { href: `${this.root}/events/`, name: 'Mi calendario', id: this.user, writable: true };
    let found = [];
    try {
      const [me] = await this.multistatus('PROPFIND', `${this.root}/user`, 0,
        '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/></d:prop></d:propfind>');
      const home = list(me?.prop['calendar-home-set']?.href)[0] || `${this.root}/`;
      const rows = await this.multistatus('PROPFIND', String(home), 1,
        '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:displayname/><d:current-user-privilege-set/></d:prop></d:propfind>');
      found = rows.filter((r) => r.prop.resourcetype && typeof r.prop.resourcetype === 'object' && 'calendar' in r.prop.resourcetype).map((r) => {
        const rights = list(r.prop['current-user-privilege-set']?.privilege).flatMap((p) => Object.keys(p || {}));
        return {
          href: r.href, name: String(r.prop.displayname || 'Calendario'), id: this.calendarId(r.href),
          writable: !rights.length || rights.some((k) => ['all', 'write', 'write-content', 'bind'].includes(k)),
        };
      });
    } catch (err) { if (err.status === 401 || !err.status) throw err; }
    if (!found.length) return [main];
    return found.sort((a, b) => (b.id === this.user) - (a.id === this.user));
  }

  calendarId(href) {
    const parts = new URL(href, this.base).pathname.split('/').filter(Boolean);
    return decodeURIComponent(parts.at(-1) === 'events' ? parts.at(-2) : parts.at(-1));
  }

  async read(from, to) {
    const calendars = await this.calendars();
    const stamp = (d) => d.toISOString().replace(/[-:]|\.\d+/g, '');
    const body = `<?xml version="1.0"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${stamp(from)}" end="${stamp(to)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
    const perCalendar = await Promise.all(calendars.map(async (cal) => {
      let rows;
      try { rows = await this.multistatus('REPORT', cal.href, 1, body); } catch (err) {
        // Un calendario secundario que falla no deja sin citas del principal.
        if (cal === calendars[0] || err.status === 401) throw err;
        return [];
      }
      return rows.filter((r) => r.prop['calendar-data']).flatMap((r) => {
        const ics = String(r.prop['calendar-data']);
        const source = { href: r.href, etag: r.prop.getetag, ics };
        return parseIcs(ics, from, to).map((e) => ({ ...e, id: `${cal.id}/${e.id}`, calendarId: cal.id, source: cal.writable ? source : null }));
      });
    }));
    return { calendars, events: perCalendar.flat().sort((a, b) => a.start.localeCompare(b.start)) };
  }

  create(calendarHref, uid, ics) {
    return this.request('PUT', `${calendarHref.replace(/\/?$/, '/')}${uid}.ics`, { body: ics, headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'If-None-Match': '*' } });
  }

  replace({ href, etag }, ics) {
    return this.request('PUT', href, { body: ics, headers: { 'Content-Type': 'text/calendar; charset=utf-8', ...(etag && { 'If-Match': etag }) } });
  }
}
module.exports = { GoogleCalendar };
