// Lógica pura, sin Electron: se prueba con node --test.

/** Correos que no estaban en la consulta anterior. La primera consulta no avisa. */
function newMails(previousIds, mails) {
  if (!previousIds) return [];
  return mails.filter((m) => !previousIds.has(m.id));
}

/** Citas con hora que empiezan dentro de `minutes` y de las que aún no se avisó. */
function dueReminders(events, now, minutes, notified) {
  const limit = now.getTime() + minutes * 60000;
  return events.filter((e) => {
    const start = new Date(e.start).getTime();
    return !e.allDay && start > now.getTime() && start <= limit && !notified.has(e.id);
  });
}


module.exports = { newMails, dueReminders };
