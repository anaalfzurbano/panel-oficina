const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { createUpdates, HIDDEN_WAIT_MS } = require('../src/updates');

function setup(t, hidden) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  const updater = Object.assign(new EventEmitter(), { checkForUpdates: async () => { throw new Error('sin internet'); }, quitAndInstall: (...a) => calls.push(['instala', ...a]) });
  const win = { hidden };
  const u = createUpdates({ updater, isHidden: () => win.hidden, beforeInstall: (h) => calls.push(['oculto', h]), onReady: (v) => calls.push(['lista', v]) });
  return { calls, updater, win, u };
}

test('con la ventana abierta espera; al cerrarla se instala una vez y vuelve oculta', (t) => {
  const { calls, updater, win, u } = setup(t, false);
  u.install(); u.windowHidden();
  updater.emit('update-downloaded', { version: '9.0.0' });
  t.mock.timers.tick(HIDDEN_WAIT_MS);
  assert.deepEqual(calls, [['lista', '9.0.0']]);
  win.hidden = true; u.windowHidden(); u.windowHidden();
  t.mock.timers.tick(HIDDEN_WAIT_MS);
  u.install();
  assert.deepEqual(calls.slice(1), [['oculto', true], ['instala', true, true]]);
});

test('si se vuelve a abrir la ventana enseguida no se cierra en la cara', (t) => {
  const { calls, updater, win, u } = setup(t, true);
  updater.emit('update-downloaded', { version: '9.0.0' });
  win.hidden = false;
  t.mock.timers.tick(HIDDEN_WAIT_MS);
  assert.equal(calls.length, 1);
});

test('sin internet no falla', async (t) => { await setup(t, true).u.check(); });
