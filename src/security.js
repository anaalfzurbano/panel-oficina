// Barreras de la ventana: solo carga los archivos del panel, sin permisos ni acceso a internet,
// y el programa solo atiende órdenes que vengan de esa página.
const fs = require('fs/promises');
const path = require('path');

const ORIGIN = 'panel://app';
const FILES = { '/index.html': 'text/html', '/style.css': 'text/css', '/office.js': 'text/javascript', '/app.js': 'text/javascript' };
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
};

const isPanelUrl = (url) => { try { const u = new URL(url); return `${u.protocol}//${u.host}` === ORIGIN; } catch { return false; } };

async function serve(url) {
  const { pathname } = new URL(url);
  if (!isPanelUrl(url) || !Object.hasOwn(FILES, pathname)) return new Response('', { status: 404 });
  const body = await fs.readFile(path.join(__dirname, 'ui', pathname.slice(1)));
  return new Response(body, { headers: { ...HEADERS, 'Content-Type': `${FILES[pathname]}; charset=utf-8` } });
}

/** Solo la página principal del panel puede dar órdenes, nunca un marco incrustado. */
function isTrusted(event) {
  const frame = event.senderFrame;
  return !!frame && frame === event.sender.mainFrame && isPanelUrl(frame.url);
}

/** Páginas que el panel puede abrir en el navegador. `mailPage` es la que la persona puso en Ajustes. */
function canOpen(url, mailPage = '') {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  if (['mail.google.com', 'calendar.google.com', 'www.google.com', 'myaccount.google.com'].includes(u.hostname)) return true;
  try { return !!mailPage && u.origin === new URL(mailPage).origin; } catch { return false; }
}

function registerScheme(protocol) {
  protocol.registerSchemesAsPrivileged([{ scheme: 'panel', privileges: { standard: true, secure: true } }]);
}
function lockSession(session) {
  session.protocol.handle('panel', (req) => serve(req.url));
  session.setPermissionRequestHandler((_wc, _permission, allow) => allow(false));
  session.setPermissionCheckHandler(() => false);
  session.webRequest.onBeforeRequest((d, done) => done({ cancel: !isPanelUrl(d.url) && !d.url.startsWith('devtools:') }));
}
module.exports = { ORIGIN, serve, isTrusted, canOpen, registerScheme, lockSession };
