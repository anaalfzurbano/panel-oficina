const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { serve, isTrusted, canOpen } = require('../src/security');

test('la ventana solo puede cargar los archivos del panel', async () => {
  assert.equal((await serve('panel://app/index.html')).status, 200);
  for (const url of ['panel://app/../main.js', 'panel://app/%2e%2e/main.js', 'panel://app/..%2fmain.js', 'panel://otro/index.html', 'panel://app/', 'panel://app/constructor']) {
    assert.equal((await serve(url)).status, 404, url);
  }
  assert.match((await serve('panel://app/app.js')).headers.get('content-security-policy'), /default-src 'none'/);
});

test('solo obedece a la página del panel', () => {
  const main = { url: 'panel://app/index.html' };
  assert.equal(isTrusted({ senderFrame: main, sender: { mainFrame: main } }), true);
  assert.equal(isTrusted({ senderFrame: { url: 'panel://app/index.html' }, sender: { mainFrame: main } }), false);
  const bad = { url: 'https://malo.example/' };
  assert.equal(isTrusted({ senderFrame: bad, sender: { mainFrame: bad } }), false);
  assert.equal(isTrusted({ senderFrame: null, sender: {} }), false);
});

test('solo abre páginas de Google o del correo elegido', () => {
  assert.ok(canOpen('https://mail.google.com/mail/?authuser=a#all/1'));
  assert.ok(canOpen('https://correo.ejemplo.com/x', 'https://correo.ejemplo.com'));
  for (const url of ['http://mail.google.com', 'https://mail.google.com.malo.es', 'https://mail.google.com@malo.es', 'file:///c:/x.exe', 'javascript:alert(1)', 'ms-msdt:x', '', 'https://otro.es']) assert.equal(canOpen(url, 'https://correo.ejemplo.com'), false, url);
});

test('la interfaz no mete texto de fuera como HTML ni código', () => {
  for (const f of ['app.js', 'office.js']) {
    const code = fs.readFileSync(path.join(__dirname, '../src/ui', f), 'utf8');
    assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/);
  }
});
