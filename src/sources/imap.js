// Correos sin leer por IMAP. Aquí solo se leen; para contestar se abren en su página.
const { ImapFlow } = require('imapflow');
const { gmailLink } = require('../links');

const PROVIDERS = {
  gmail: { host: 'imap.gmail.com', port: 993 },
  imap: {},
};

function explain(err) {
  if (err.authenticationFailed) return new Error('El correo no ha aceptado el usuario o la contraseña. En Gmail hace falta una "contraseña de aplicación".');
  if (['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ETIMEDOUT', 'ENETUNREACH'].includes(err.code)) return new Error('No se puede conectar con el servidor de correo. Revisa internet y el nombre del servidor.');
  return new Error(`No se ha podido leer el correo (${err.message}).`);
}

async function fetchImap(mail, password) {
  const preset = PROVIDERS[mail.type];
  const client = new ImapFlow({
    host: preset.host || mail.host,
    port: preset.port || Number(mail.port) || 993,
    secure: true,
    auth: { user: mail.user, pass: password },
    logger: false,
    connectionTimeout: 15000,
    socketTimeout: 30000,
  });
  client.on('error', () => {}); // el fallo llega también por la promesa
  try {
    await client.connect();
    const box = await client.mailboxOpen('INBOX', { readOnly: true });
    const since = new Date(Date.now() - 30 * 86400000);
    const uids = (await client.search({ seen: false, since }, { uid: true })) || [];
    const latest = uids.sort((a, b) => a - b).slice(-50);
    const out = [];
    if (latest.length) {
      for await (const msg of client.fetch(latest, { uid: true, envelope: true, internalDate: true, threadId: mail.type === 'gmail' }, { uid: true })) {
        const from = (msg.envelope.from || [])[0] || {};
        out.push({
          id: `${box.uidValidity}-${msg.uid}`,
          from: from.name || from.address || 'Remitente desconocido',
          address: (from.address || '').toLowerCase(),
          subject: msg.envelope.subject || '(Sin asunto)',
          date: new Date(msg.internalDate || msg.envelope.date).toISOString(),
          url: mail.type === 'gmail' ? gmailLink(mail.user, msg.threadId) : mail.web,
        });
      }
    }
    return out.sort((a, b) => b.date.localeCompare(a.date));
  } catch (err) {
    throw explain(err);
  } finally {
    client.close();
  }
}
module.exports = { fetchImap, PROVIDERS };
