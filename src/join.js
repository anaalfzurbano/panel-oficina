// Une por cliente lo que llega de cada sitio: correos, citas, tareas y listados de MN Program.
const STATUSES = ['Por hacer', 'En curso', 'Esperando al cliente', 'Hecha'];

/** "Talleres Norte, S.L." y "TALLERES NORTE SL" son el mismo cliente. */
function key(name) {
  return String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/\./g, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/ (sl|slu|sa|sau|slp|sll|cb|sc)$/, '');
}

/** Devuelve siempre la misma forma de escribir un nombre: la primera que se vio. */
function directory() {
  const names = new Map();
  return {
    names,
    add(name) { const k = key(name); if (!k) return ''; if (!names.has(k)) names.set(k, String(name).trim()); return names.get(k); },
  };
}

function join({ mails, events, agenda, tasks, done, mn }) {
  const rows = (kind) => mn[kind]?.rows ?? [];
  const clients = directory(), workers = directory(), card = new Map(), byEmail = new Map();
  for (const c of rows('clients')) {
    const name = clients.add(c.name);
    if (!name) continue;
    if (!card.has(name)) card.set(name, { ...c, name });
    for (const mail of c.email.split(/[\s;,]+/)) if (mail.includes('@')) byEmail.set(mail, name);
  }
  // Los nombres de MN están mejor escritos que los apuntados a mano: mandan ellos.
  for (const t of rows('tasks')) { clients.add(t.client); workers.add(t.worker); }
  const named = (x) => ({ ...x, client: clients.add(x.client) });
  const withWorker = (t) => ({ ...named(t), worker: workers.add(t.worker) });
  const open = tasks.map(withWorker), closed = done.map(withWorker);
  const cases = rows('cases').map((c) => ({ ...named(c), owner: workers.add(c.owner) }));
  const invoices = rows('invoices').map(named);
  const labelled = [...new Set([...agenda, ...events].map((e) => e.client))];
  labelled.forEach((c) => clients.add(c));

  // Un nombre muy corto aparecería dentro de cualquier título. Gana el más largo.
  const known = [...clients.names].filter(([k]) => k.length >= 4).sort((a, b) => b[0].length - a[0].length);
  const mentioned = (text) => { const t = ` ${key(text)} `; return known.find(([k]) => t.includes(` ${k} `))?.[1] ?? ''; };
  const meeting = (e) => ({ ...e, client: clients.add(e.client) || mentioned(e.title) });
  return {
    mails: mails.map((m) => ({ ...m, client: byEmail.get(String(m.address ?? '').toLowerCase()) ?? clients.names.get(key(m.from)) ?? '' })),
    events: events.map(meeting),
    agenda: agenda.map(meeting),
    tasks: open,
    office: {
      statuses: STATUSES, tasks: [...open, ...closed], cases, invoices,
      workers: [...workers.names.values()],
      clients: [...clients.names.values()].map((name) => card.get(name) ?? { name, contact: '', phone: '', email: '', address: '' }),
      quotes: [], docs: [], history: [], timer: null, shifts: {}, week: {},
    },
  };
}
module.exports = { join, key };
