const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, safeStorage, shell, nativeImage, dialog, protocol, session, powerMonitor } = require('electron');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { newMails, dueReminders } = require('./model');
const { splitEntries, readForm, toIcs, editTask } = require('./entries');
const { calendarLink, prefilledLink, calendarIdFromIcs } = require('./links');
const { createUpdates } = require('./updates');
const { GoogleCalendar } = require('./sources/google');
const { demo, act, view } = require('./sources/demo');
const { fetchIcs } = require('./sources/ics');
const { fetchImap } = require('./sources/imap');
const { join } = require('./join');
const { ORIGIN, isTrusted, canOpen, registerScheme, lockSession } = require('./security');
const { readMnFile, guess, toRecords, KINDS } = require('./sources/mn');
const { fetchOutlook, openOutlookMail } = require('./sources/outlook');

const REFRESH_MS = 3 * 60 * 1000;
const REMINDER_MINUTES = 15;
const DAYS_AHEAD = 14;
const TASK_DAYS = 60; // tareas desde dos meses atrás hasta dos meses adelante
const ICON = path.join(__dirname, '..', 'build', 'icon.png');

const DEFAULTS = {
  name: '',
  autostart: true,
  mail: { type: 'none', user: '', host: '', port: 993, web: '', secret: '' },
  calendar: { type: 'none', secret: '' },
  mn: {}, // por tipo de listado exportado de MN Program: { file, map }
};

let updates = null;
let win, tray, settings, quitting = false, running = null, retry;
let knownMailIds = null;
const remindedEvents = new Set();
const live = new Set(); // avisos en pantalla; sin referencia se pierden sus clics
let sources = new Map(); // id de tarea -> cita original, para poder cambiarla
let example = null;
let state = { demo: true, mails: [], events: [], agenda: [], tasks: [], done: [], mn: {}, calendars: [], errors: {}, connected: {}, updatedAt: null };

// ---------- Ajustes ----------
const settingsFile = () => path.join(app.getPath('userData'), 'ajustes.json');
function loadSettings() {
  try {
    const s = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    return { ...DEFAULTS, ...s, mail: { ...DEFAULTS.mail, ...s.mail }, calendar: { ...DEFAULTS.calendar, ...s.calendar }, mn: s.mn?.file ? { tasks: s.mn } : s.mn || {} };
  } catch { return structuredClone(DEFAULTS); }
}
function writeSettings() {
  const tmp = `${settingsFile()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2));
  fs.renameSync(tmp, settingsFile());
}
// La contraseña y el enlace privado del calendario se cifran con la cuenta de Windows.
function encrypt(text) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Este ordenador no permite guardar la contraseña de forma segura.');
  return safeStorage.encryptString(text).toString('base64');
}
function decrypt(b64) {
  if (!b64) return '';
  try { return safeStorage.decryptString(Buffer.from(b64, 'base64')); } catch { return ''; }
}
function publicSettings() {
  const { mail, calendar } = settings;
  return {
    name: settings.name, autostart: settings.autostart,
    mail: { type: mail.type, user: mail.user, host: mail.host, port: mail.port, web: mail.web, hasSecret: !!mail.secret },
    calendar: { type: calendar.type, hasSecret: !!calendar.secret },
    mn: Object.fromEntries(Object.entries(settings.mn).map(([kind, link]) => [kind, path.basename(link.file)])),
  };
}
function applyAutostart() {
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.autostart });
}

// ---------- Datos ----------
const isDemo = () => settings.mail.type === 'none' && settings.calendar.type === 'none' && !Object.keys(settings.mn).length;

const google = () => new GoogleCalendar(settings.mail.user, decrypt(settings.mail.secret));

async function readCalendar() {
  const from = new Date(); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - TASK_DAYS);
  const to = new Date(from); to.setDate(to.getDate() + 2 * TASK_DAYS);
  const user = settings.mail.type === 'gmail' ? settings.mail.user : '';
  let entries, calendars = [];
  if (settings.calendar.type === 'google') {
    ({ events: entries, calendars } = await google().read(from, to));
  } else {
    const url = decrypt(settings.calendar.secret);
    const calendarId = calendarIdFromIcs(url);
    // Solo un calendario de Google tiene páginas de Google que abrir.
    entries = (await fetchIcs(url, from, to)).map((e) => ({ ...e, calendarId }));
  }
  for (const e of entries) e.url = e.calendarId ? calendarLink(e, e.calendarId, user) : '';
  sources = new Map(entries.filter((e) => e.source).map((e) => [e.id, e.source]));
  const { events, agenda, tasks, done } = splitEntries(entries, new Date(), DAYS_AHEAD);
  const clean = ({ id, title, client, location, allDay, start, end, url }) => ({ id, title, client, location, allDay, start, end, url });
  return { events: events.map(clean), agenda: agenda.map(clean), tasks, done, calendars: calendars.filter((c) => c.writable).map(({ href, name }) => ({ href, name })) };
}

/** Lee cada listado de MN por separado: si uno falla, los demás siguen y de ese queda lo último leído. */
async function readMn(errors) {
  const out = {};
  await Promise.all(Object.keys(KINDS).map(async (kind) => {
    const link = settings.mn[kind];
    if (!link) return;
    try {
      const t = await readMnFile(link.file, kind);
      out[kind] = { rows: toRecords(t, link.map, kind), updated: t.updated };
    } catch (err) {
      errors[`mn-${kind}`] = err.message;
      if (state.mn?.[kind]) out[kind] = state.mn[kind];
    }
  }));
  return out;
}

async function collect() {
  if (isDemo()) {
    example ??= demo();
    return { demo: true, ...view(example), done: [], mn: {}, calendars: [], errors: {}, connected: { mail: true, calendar: true, tasks: true }, canAdd: true, canEdit: true };
  }
  const { mail, calendar } = settings;
  const usesOutlook = mail.type === 'outlook' || calendar.type === 'outlook';
  const outlook = usesOutlook ? fetchOutlook(DAYS_AHEAD) : null;
  const mailJob = mail.type === 'outlook' ? outlook.then((o) => o.mails)
    : mail.type === 'none' ? [] : fetchImap(mail, decrypt(mail.secret));
  const calJob = ['google', 'ics'].includes(calendar.type) ? readCalendar() : null;
  const mnErrors = {};
  const mnJob = readMn(mnErrors);
  const none = { events: [], agenda: [], tasks: [], done: [], calendars: [] };
  const [m, c, o] = await Promise.allSettled([mailJob, calJob ?? none, outlook]);
  const mn = await mnJob;
  // Si algo falla se conserva lo último que se vio, con el aviso del fallo.
  const errors = { ...mnErrors };
  const before = state.demo ? none : state;
  let found = none;
  if (c.status === 'fulfilled') found = c.value; else errors.calendar = c.reason.message;
  const keepCalendar = c.status === 'rejected';
  const tasksOf = (source) => before.tasks.filter((x) => x.source === source);
  let outlookTasks = [], events = keepCalendar ? before.events : found.events;
  if (usesOutlook) {
    if (o.status === 'fulfilled') {
      outlookTasks = o.value.tasks.map((t) => ({ ...t, source: 'Outlook' }));
      if (calendar.type === 'outlook') events = o.value.events;
    } else {
      errors[calendar.type === 'outlook' ? 'calendar' : 'mail'] = o.reason.message;
      outlookTasks = tasksOf('Outlook');
      if (calendar.type === 'outlook') events = before.events;
    }
  }
  if (m.status === 'rejected') errors.mail = m.reason.message;
  const all = {
    demo: false,
    mails: m.status === 'fulfilled' ? m.value : state.demo ? [] : state.mails,
    events,
    agenda: calendar.type === 'outlook' ? events : keepCalendar ? before.agenda : found.agenda,
    tasks: [...(keepCalendar ? tasksOf(undefined) : found.tasks), ...outlookTasks, ...(mn.tasks?.rows ?? [])],
    done: keepCalendar ? before.done : found.done,
    calendars: keepCalendar ? before.calendars : found.calendars,
    mn,
    errors,
    connected: { mail: mail.type !== 'none', calendar: calendar.type !== 'none', tasks: usesOutlook || !!calJob || !!settings.mn.tasks },
    canAdd: !!calJob,
    canEdit: calendar.type === 'google',
  };
  return { ...all, ...join(all) };
}

function refresh() {
  running ??= (async () => {
    const next = await collect();
    state = { ...next, updatedAt: new Date().toISOString() };
    if (!state.demo && !state.errors.mail) {
      announce(newMails(knownMailIds, state.mails));
      knownMailIds = new Set(state.mails.map((m) => m.id));
    }
    remind();
    push();
    // Al encender el ordenador internet puede tardar: se reintenta pronto.
    clearTimeout(retry);
    // Con una contraseña rechazada no se insiste: Google podría bloquear la cuenta.
    if (Object.values(state.errors).some((e) => !/no ha aceptado/.test(e))) retry = setTimeout(refresh, 45 * 1000);
  })().finally(() => { running = null; });
  return running;
}
const snapshot = () => ({
  ...state,
  mn: Object.fromEntries(Object.entries(state.mn ?? {}).filter(([, l]) => l).map(([kind, l]) => [kind, { updated: l.updated, count: l.rows.length }])),
  settings: publicSettings(), version: app.getVersion(), newVersion: updates?.version() || null,
});
function push() {
  if (win && !win.isDestroyed()) win.webContents.send('state', snapshot());
  const n = state.mails.length;
  tray?.setToolTip(state.demo ? 'Panel de Oficina (datos de ejemplo)' : `Panel de Oficina: ${n} ${n === 1 ? 'correo' : 'correos'} sin leer`);
}

// ---------- Avisos ----------
function notify(title, body, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: ICON });
  live.add(n);
  n.on('click', () => { live.delete(n); onClick(); });
  n.on('close', () => live.delete(n));
  n.show();
}
function announce(mails) {
  if (mails.length > 3) return notify(`${mails.length} correos nuevos`, mails.slice(0, 3).map((m) => m.from).join(', '), showWindow);
  for (const m of mails) notify(`Correo de ${m.from}`, m.subject, () => openMail(m.id).catch(showWindow));
}
function remind() {
  if (state.demo) return;
  for (const e of dueReminders(state.events, new Date(), REMINDER_MINUTES, remindedEvents)) {
    remindedEvents.add(e.id);
    const time = new Date(e.start).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    notify(`A las ${time}: ${e.title}`, e.location || 'Cita del calendario', () => (e.url ? openItem(e.id) : showWindow()));
  }
}

async function openMail(id) {
  const mail = state.mails.find((m) => m.id === id);
  if (state.demo || !mail) return;
  if (settings.mail.type === 'outlook') return openOutlookMail(id);
  await openWeb(mail.url);
}
async function openItem(id) {
  await openWeb([...state.events, ...state.agenda, ...state.tasks, ...state.done].find((e) => e.id === id)?.url);
}
async function openWeb(url) {
  if (canOpen(url, settings.mail.web)) await shell.openExternal(url);
}

// ---------- Apuntar y completar ----------
async function addEntry(input) {
  const entry = readForm(input);
  if (state.demo) {
    act(example, input.kind === 'task' ? 'addTask' : 'addEvent', input);
    await reload();
    return { message: 'Apuntado solo como ejemplo. Con tu cuenta conectada irá a Google Calendar.' };
  }
  if (settings.calendar.type === 'google') {
    const target = state.calendars.find((c) => c.href === input.calendar) || state.calendars[0];
    if (!target) throw new Error('No hay ningún calendario donde apuntar. Pulsa Actualizar y prueba otra vez.');
    const uid = randomUUID();
    try {
      await google().create(target.href, uid, toIcs(entry, uid));
      await reload();
      return { message: 'Apuntado en Google Calendar.' };
    } catch (err) {
      // Sin respuesta clara podría haberse guardado: no se ofrece un duplicado.
      if (!err.status || err.status === 401) throw err;
    }
  }
  await openWeb(prefilledLink(entry, settings.mail.type === 'gmail' ? settings.mail.user : ''));
  return { message: 'Se ha abierto Google Calendar con todo escrito. Pulsa Guardar allí.' };
}
async function saveTask({ id, changes }) {
  const done = changes.status === 'Hecha';
  const source = sources.get(String(id));
  if (!source) throw new Error('Esa tarea no se puede cambiar desde el panel.');
  try { await google().replace(source, editTask(source.ics, changes)); } finally { await reload(); }
  return { message: done ? 'Tarea hecha. También queda marcada en Google Calendar.' : 'Tarea cambiada. También en Google Calendar.' };
}
// Expedientes, cobros, jornada...: de momento solo existen en la oficina de ejemplo.
async function officeAction({ action, payload }) {
  if (!state.demo) throw new Error('Esta parte todavía no está conectada.');
  const message = act(example, String(action), payload);
  await reload();
  return { message };
}
// ---------- Listados de MN Program ----------
let chosenMn = null;
const mnKind = (kind) => { if (!Object.hasOwn(KINDS, kind)) throw new Error('Ese listado no existe.'); return kind; };
async function chooseMn(kind) {
  mnKind(kind);
  const res = await dialog.showOpenDialog(win, { title: 'Listado exportado de MN Program', properties: ['openFile'], filters: [{ name: 'Excel o CSV', extensions: ['xlsx', 'csv'] }] });
  if (res.canceled) return { canceled: true };
  const table = await readMnFile(res.filePaths[0], kind);
  chosenMn = { kind, file: res.filePaths[0], headers: table.headers };
  return { name: path.basename(chosenMn.file), headers: [...new Set(table.headers.filter(Boolean))], map: guess(table.headers, kind) };
}
async function linkMn({ kind, map }) {
  if (chosenMn?.kind !== mnKind(kind)) throw new Error('Elige antes el archivo.');
  const fields = Object.keys(KINDS[kind]);
  const clean = Object.fromEntries(fields.map((f) => [f, chosenMn.headers.includes(map[f]) ? map[f] : '']));
  if (!clean[fields[0]]) throw new Error('Elige la primera columna: es la única que hace falta siempre.');
  settings.mn = { ...settings.mn, [kind]: { file: chosenMn.file, map: clean } };
  writeSettings();
  await reload();
  const error = state.errors[`mn-${kind}`];
  return error ? { error } : { message: `Listado añadido con ${state.mn[kind].rows.length} ${state.mn[kind].rows.length === 1 ? 'fila' : 'filas'}.` };
}
async function unlinkMn(kind) {
  const { [mnKind(kind)]: _gone, ...rest } = settings.mn;
  settings.mn = rest;
  if (state.mn) state = { ...state, mn: { ...state.mn, [kind]: undefined } };
  writeSettings();
  await reload();
  return { message: 'Listado quitado del panel. El archivo no se ha tocado.' };
}
async function writeMail(to) {
  if (!/^[^\s@<>,;]+@[^\s@<>,;]+$/.test(to)) throw new Error('Ese correo no es válido.');
  const q = new URLSearchParams({ view: 'cm', fs: '1', to });
  if (settings.mail.type === 'gmail') q.set('authuser', settings.mail.user);
  await openWeb(`https://mail.google.com/mail/?${q}`);
}
async function saveName(name) {
  settings.name = String(name ?? '').trim().slice(0, 60);
  writeSettings();
  push();
  return {};
}
const openCalendar = () => openWeb(`https://calendar.google.com/calendar/r/week${settings.mail.type === 'gmail' ? `?authuser=${encodeURIComponent(settings.mail.user)}` : ''}`);
async function reload() {
  await running; // la consulta en curso puede ser anterior al cambio
  await refresh();
}

// ---------- Ventana ----------
function showWindow() {
  if (!win || win.isDestroyed()) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 760, minHeight: 560, show: false, autoHideMenuBar: true,
    backgroundColor: '#f5f7f8', icon: ICON, title: 'Cargando el panel',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, devTools: !app.isPackaged },
  });
  win.removeMenu();
  // Tras actualizarse con la ventana cerrada, vuelve sin molestar.
  const hidden = settings.reopenHidden;
  if (hidden) { delete settings.reopenHidden; writeSettings(); }
  win.once('ready-to-show', () => { if (!hidden) win.show(); });
  win.on('hide', () => updates?.windowHidden());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // Cerrar la ventana la deja junto al reloj para que sigan llegando los avisos.
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  // Al volver de Gmail o del calendario se ve ya lo que se haya cambiado allí.
  win.on('focus', () => { if (state.updatedAt && Date.now() - new Date(state.updatedAt) > 30 * 1000) refresh(); });
  win.loadURL(`${ORIGIN}/index.html`);
}

function saveSettings(input) {
  const str = (v) => String(v ?? '').trim();
  const pick = (v, allowed) => (allowed.includes(v) ? v : 'none');
  const next = structuredClone(settings);
  next.name = str(input.name).slice(0, 60);
  next.autostart = !!input.autostart;
  const mailType = pick(input.mail.type, ['none', 'outlook', 'gmail', 'imap']);
  const user = str(input.mail.user), host = str(input.mail.host);
  // La contraseña guardada solo vale para la misma cuenta y el mismo servidor.
  const same = mailType === settings.mail.type && user === settings.mail.user && host === settings.mail.host;
  const password = mailType === 'gmail' ? str(input.mail.password).replace(/\s/g, '') : String(input.mail.password ?? '');
  next.mail = {
    type: mailType, user, host, port: Number(input.mail.port) || 993, web: str(input.mail.web),
    secret: password ? encrypt(password) : same ? settings.mail.secret : '',
  };
  if (['gmail', 'imap'].includes(mailType) && (!user || !next.mail.secret)) throw new Error('Faltan la dirección de correo o la contraseña.');
  if (mailType === 'imap' && !host) throw new Error('Falta el servidor de correo.');
  const calType = pick(input.calendar.type, ['none', 'google', 'outlook', 'ics']);
  if (calType === 'google' && mailType !== 'gmail') throw new Error('Para usar Google Calendar elige Gmail como correo: usan la misma cuenta.');
  const url = str(input.calendar.url);
  if (url && !/^(https|webcal):\/\//i.test(url)) throw new Error('El enlace del calendario tiene que empezar por https://');
  next.calendar = { type: calType, secret: calType !== 'ics' ? '' : url ? encrypt(url) : settings.calendar.secret };
  if (calType === 'ics' && !next.calendar.secret) throw new Error('Falta el enlace del calendario.');

  const mailChanged = JSON.stringify(next.mail) !== JSON.stringify(settings.mail);
  const calChanged = JSON.stringify(next.calendar) !== JSON.stringify(settings.calendar);
  settings = next;
  writeSettings();
  applyAutostart();
  if (mailChanged) { knownMailIds = null; state = { ...state, mails: [] }; }
  if (calChanged || (mailChanged && calType === 'google')) { sources = new Map(); state = { ...state, events: [], agenda: [], tasks: [], done: [], calendars: [] }; }
}

app.commandLine.appendSwitch('lang', 'es-ES'); // fechas y horas en español

registerScheme(protocol);
// Toda orden de la ventana pasa por aquí; las de otro origen se descartan.
const handle = (channel, fn) => ipcMain.handle(channel, async (event, arg) => {
  if (!isTrusted(event)) throw new Error('Origen no permitido');
  return fn(arg);
});
const answer = (fn) => async (arg) => { try { return await fn(arg); } catch (err) { return { error: err.message }; } };

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId('es.paneloficina.app');
  app.on('second-instance', showWindow);
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => {});
  app.whenReady().then(() => {
    lockSession(session.defaultSession);
    settings = loadSettings();
    applyAutostart();
    handle('state', () => snapshot());
    handle('refresh', async () => { await refresh(); });
    handle('update', () => updates?.install());
    handle('open-mail', (id) => openMail(String(id)));
    handle('open-item', (id) => openItem(String(id)));
    handle('open-calendar', () => openCalendar());
    handle('write-mail', (to) => writeMail(String(to)));
    handle('app-password', () => openWeb('https://myaccount.google.com/apppasswords'));
    handle('add', answer(addEntry));
    handle('save-task', answer(saveTask));
    handle('office', answer(officeAction));
    handle('name', answer(saveName));
    handle('mn-choose', answer(chooseMn));
    handle('mn-link', answer(linkMn));
    handle('mn-unlink', answer(unlinkMn));
    handle('save', answer(async (input) => { saveSettings(input); await reload(); return { errors: state.errors }; }));
    createWindow();
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir el panel', click: showWindow },
      { label: 'Actualizar ahora', click: () => refresh() },
      { type: 'separator' },
      { label: 'Salir', click: () => app.quit() },
    ]));
    tray.on('click', showWindow);
    if (app.isPackaged) {
      updates = createUpdates({
        updater: require('electron-updater').autoUpdater,
        isHidden: () => !win || win.isDestroyed() || !win.isVisible(),
        beforeInstall: (reopenHidden) => { settings.reopenHidden = reopenHidden; writeSettings(); },
        onReady: push,
        log: (err) => console.error('Actualización:', err?.message),
      });
      updates.start();
    }
    powerMonitor.on('resume', () => setTimeout(refresh, 5000));
    refresh();
    setInterval(refresh, REFRESH_MS);
    setInterval(remind, 60 * 1000);
  });
}
