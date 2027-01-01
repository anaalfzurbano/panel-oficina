// Datos inventados para enseñar el panel antes de conectar nada.
function at(now, days, h = 0, m = 0) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h, m).toISOString();
}

function demo(now = new Date()) {
  const ev = (id, title, d, h, m, mins, location = '') => ({
    id, title, location, allDay: false, start: at(now, d, h, m), end: at(now, d, h, m + mins),
  });
  const mail = (id, from, subject, minsAgo) => ({
    id, from, subject, date: new Date(now.getTime() - minsAgo * 60000).toISOString(),
  });
  const task = (id, title, worker, client, d) => ({
    id, title, worker, client, due: d === null ? null : at(now, d), canComplete: true,
  });
  return {
    events: [
      ev('e1', 'Visita a Talleres Norte', 0, 9, 30, 60, 'Polígono Norte, nave 4'),
      ev('e2', 'Llamada con la Comunidad Sol 14', 0, 12, 0, 30),
      ev('e3', 'Reunión con los trabajadores', 0, 17, 0, 45, 'Oficina'),
      ev('e4', 'Firma del presupuesto de Bar La Plaza', 1, 10, 0, 30, 'Oficina'),
      ev('e5', 'Revisión con Clínica Dental Ríos', 3, 11, 30, 60),
    ],
    mails: [
      mail('m1', 'Talleres Norte', 'Cambio de hora para la visita', 12),
      mail('m2', 'Bar La Plaza', 'Duda sobre el presupuesto', 47),
      mail('m3', 'Proveedor Martín', 'Factura del mes', 130),
      mail('m4', 'Clínica Dental Ríos', 'Documentación que faltaba', 1500),
    ],
    tasks: [
      task('t1', 'Revisar el presupuesto antes de la firma', 'Jefe', 'Bar La Plaza', 0),
      task('t2', 'Llamar para confirmar la visita', 'Jefe', 'Talleres Norte', -1),
      task('t3', 'Cerrar las facturas del mes', 'Jefe', '', 4),
      task('t4', 'Preparar la documentación de la comunidad', 'Trabajador 1', 'Comunidad Sol 14', 0),
      task('t5', 'Pedir el material a Proveedor Martín', 'Trabajador 1', 'Talleres Norte', 2),
      task('t6', 'Archivar los papeles recibidos', 'Trabajador 1', 'Clínica Dental Ríos', null),
      task('t7', 'Enviar el recordatorio de pago', 'Trabajador 2', 'Comunidad Sol 14', -3),
      task('t8', 'Actualizar los datos de contacto', 'Trabajador 2', 'Clínica Dental Ríos', 1),
    ],
  };
}
module.exports = { demo };
