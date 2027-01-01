const test = require('node:test');
const assert = require('node:assert');
const { demo, act, view, worked } = require('../src/sources/demo');
const now = new Date('2027-01-04T11:00:00Z');

test('completar una tarea la quita de pendientes y la apunta en el historial del cliente', () => {
  const d = demo(now), before = view(d).tasks.length;
  act(d, 'timer', { id: 't2' }, now);
  act(d, 'moveTask', { id: 't2', status: 'Hecha' }, new Date(+now + 12 * 60000));
  assert.equal(view(d).tasks.length, before - 1);
  assert.equal(d.tasks.find((t) => t.id === 't2').spent, 12);
  assert.equal(d.timer, null);
  assert.match(d.history.at(-1).text, /Hecha: Llamar/);
});

test('guardar una tarea con otro cliente suelta el expediente que no es suyo', () => {
  const d = demo(now);
  act(d, 'saveTask', { id: 't5', title: 'x', status: 'En curso', client: 'Cliente nuevo', caseId: 'EXP-014', est: '40', date: '' }, now);
  const t = d.tasks.find((x) => x.id === 't5');
  assert.deepEqual([t.caseId, t.est, t.due, t.status], ['', 40, null, 'En curso']);
  assert.ok(d.clients.some((c) => c.name === 'Cliente nuevo'));
});

test('jornada: descuenta pausas y no deja fichar fuera de orden', () => {
  const at = (m) => new Date(+now + m * 60000);
  const d = demo(now), w = 'Trabajador 2';
  assert.throws(() => act(d, 'clock', { worker: w, type: 'out' }, now), /no toca/);
  act(d, 'clock', { worker: w, type: 'in' }, at(0));
  act(d, 'clock', { worker: w, type: 'pause' }, at(60));
  act(d, 'clock', { worker: w, type: 'in' }, at(90));
  assert.equal(worked(d.shifts[w], at(120)), 90);
  act(d, 'clock', { worker: w, type: 'out' }, at(150));
  assert.equal(worked(d.shifts[w], at(500)), 120);
});

test('expedientes, notas y clientes: numeración y errores claros', () => {
  const d = demo(now);
  assert.match(act(d, 'addCase', { title: 'Nuevo', client: 'Bar La Plaza' }, now), /EXP-017/);
  assert.throws(() => act(d, 'addClient', { name: 'bar la plaza' }, now), /Ya hay/);
  assert.throws(() => act(d, 'addNote', { kind: 'Nota', text: ' ', client: 'x' }, now), /Escribe/);
  assert.throws(() => act(d, 'constructor', {}, now), /no existe/);
});
