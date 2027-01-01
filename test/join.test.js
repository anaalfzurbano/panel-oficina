const test = require('node:test');
const assert = require('node:assert');
const { join, key } = require('../src/join');

const task = (title, client, worker) => ({ id: title, title, client, worker, due: null, status: 'Por hacer' });
const event = (title, client = '') => ({ id: title, title, client, start: '2027-01-02T10:00:00Z', end: '2027-01-02T11:00:00Z' });

test('el mismo cliente escrito de varias formas queda en una sola ficha', () => {
  assert.equal(key('Talleres Norte, S.L.'), key('TALLERES NORTE SL'));
  const r = join({
    mn: {
      clients: { rows: [{ name: 'Clínica Ríos, S.L.', email: 'info@rios.es; otra@rios.es', phone: '600', contact: '', address: '' }] },
      cases: { rows: [{ id: '7', title: 'Reforma', client: 'CLINICA RIOS SL', owner: 'luis', phase: 'Inicio', deadline: null }] },
      invoices: { rows: [{ id: 'F1', client: 'Clinica Rios', amount: 10, due: null, paid: false }] },
    },
    tasks: [task('Llamar', 'clinica rios', 'Luis'), task('Sin nadie', '', '')], done: [task('Ya', 'Otro', 'Luis')],
    events: [event('Visita a Clínica Ríos')], agenda: [event('Visita a Clínica Ríos'), event('Comida'), event('Firma', 'Clínica Ríos')],
    mails: [{ from: 'Recepción', address: 'Otra@rios.es' }, { from: 'Otro', address: 'x@y.es' }, { from: 'Banco', address: 'b@b.es' }],
  });
  const name = 'Clínica Ríos, S.L.';
  assert.deepEqual(r.office.clients.map((c) => c.name), [name, 'Otro']);
  assert.deepEqual([r.tasks[0].client, r.office.cases[0].client, r.office.invoices[0].client], [name, name, name]);
  assert.deepEqual(r.agenda.map((e) => e.client), [name, '', name]);
  assert.deepEqual(r.mails.map((m) => m.client), [name, 'Otro', '']);
  assert.deepEqual(r.office.workers, ['Luis']);
  assert.equal(r.tasks[1].client, '');
});

test('un nombre corto no se confunde con una palabra del título', () => {
  const r = join({ mn: {}, mails: [], done: [], tasks: [task('x', 'Sol', ''), task('y', 'Norte', '')], events: [], agenda: [event('Tomar el sol'), event('Viaje al nortecito')] });
  assert.deepEqual(r.agenda.map((e) => e.client), ['', '']);
});
