const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, safeStorage, shell, nativeImage, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { newMails, dueReminders } = require('./model');
const { splitEntries, readForm, toIcs, markDone } = require('./entries');
const { calendarLink, prefilledLink, calendarIdFromIcs } = require('./links');
const { createUpdates } = require('./updates');
const { GoogleCalendar } = require('./sources/google');
const { demo, act, view } = require('./sources/demo');
const { fetchIcs } = require('./sources/ics');
const { fetchImap } = require('./sources/imap');
const { readMnFile, guess, toTasks } = require('./sources/mn');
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
  mn: null, // { file, map }: listado de tareas exportado de MN Program
};

let updates = null;
let win, tray, settings, quitting = false, running = null, retry;
let knownMailIds = null;
const remindedEvents = new Set();
const live = new Set(); // avisos en pantalla; sin referencia se pierden sus clics
let sources = new Map(); // id de tarea -> cita original, para poder cambiarla
let example = null;
let state = { demo: true, mails: [], events: [], agenda: [], tasks: [], calendars: [], errors: {}, connected: {}, updatedAt: null };

// ---------- Ajustes ----------
const settingsFile = () => path.join(app.getPath('userData'), 'ajustes.json');
function loadSettings() {
  try {
    const s = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    return { ...DEFAULTS, ...s, mail: { ...DEFAULTS.mail, ...s.mail }, calendar: { ...DEFAULTS.calendar, ...s.calendar } };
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
    mn: settings.mn ? path.basename(settings.mn.file) : '',
  };
}
function applyAutostart() {
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.autostart });
}

// ---------- Datos ----------
const isDemo = () => settings.mail.type === 'none' && settings.calendar.type === 'none' && !settings.mn;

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
  const { events, tasks } = splitEntries(entries, new Date(), DAYS_AHEAD);
  const clean = ({ id, title, location, allDay, start, end, url }) => ({ id, title, location, allDay, start, end, url });
  const agenda = entries.filter((e) => !/^\s*(tarea|hecha):/i.test(e.title)).map(clean);
  return { events: events.map(clean), agenda, tasks, calendars: calendars.filter((c) => c.writable).map(({ href, name }) => ({ href, name })) };
}

async function collect() {
  if (isDemo()) {
    example ??= demo();
    return { demo: true, ...view(example), calendars: [], errors: {}, connected: { mail: true, calendar: true, tasks: true }, canAdd: true };
  }
  const { mail, calendar } = settings;
  const usesOutlook = mail.type === 'outlook' || calendar.type === 'outlook';
  const outlook = usesOutlook ? fetchOutlook(DAYS_AHEAD) : null;
  const mailJob = mail.type === 'outlook' ? outlook.then((o) => o.mails)
    : mail.type === 'none' ? [] : fetchImap(mail, decrypt(mail.secret));
  const calJob = ['google', 'ics'].includes(calendar.type) ? readCalendar() : null;
  const mnJob = settings.mn ? readMnFile(settings.mn.file).then((t) => ({ tasks: toTasks(t, settings.mn.map), updated: t.updated })) : null;
  const [m, c, t, l, a, n] = await Promise.allSettled([
    mailJob,
    calJob ? calJob.then((r) => r.events) : calendar.type === 'outlook' ? outlook.then((o) => o.events) : [],
    Promise.all([calJob?.then((r) => r.tasks) ?? [], outlook?.then((o) => o.tasks) ?? []]).then((r) => r.flat()),
    calJob ? calJob.then((r) => r.calendars) : [],
    calJob ? calJob.then((r) => r.agenda) : [],
    mnJob,
  ]);
  const errors = {};
  // Si algo falla se conserva lo último que se vio, con el aviso del fallo.
  const keep = (key, name, r) => {
    if (r.status === 'fulfilled') return r.value;
    errors[name] = r.reason.message;
    return state.demo ? [] : state[key];
  };
  const fromMn = (x) => x.source === 'MN Program';
  const tasks = keep('tasks', 'tasks', t).filter((x) => !fromMn(x));
  const mnTasks = n.status === 'fulfilled' ? n.value?.tasks ?? [] : state.tasks.filter(fromMn);
  if (n.status === 'rejected') errors.mn = n.reason.message;
  return {
    demo: false,
    mails: keep('mails', 'mail', m), events: keep('events', 'calendar', c), tasks: [...tasks, ...mnTasks],
    agenda: a.status === 'fulfilled' ? a.value : state.agenda,
    mnUpdated: n.status === 'fulfilled' ? n.value?.updated ?? null : state.mnUpdated,
    calendars: l.status === 'fulfilled' ? l.value : state.calendars,
    errors,
    connected: { mail: mail.type !== 'none', calendar: calendar.type !== 'none', tasks: usesOutlook || !!calJob || !!mnJob },
    canAdd: !!calJob,
  };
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
    if (Object.keys(state.errors).length) retry = setTimeout(refresh, 45 * 1000);
  })().finally(() => { running = null; });
  return running;
}
const snapshot = () => ({ ...state, settings: publicSettings(), version: app.getVersion(), newVersion: updates?.version() || null });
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
  await openWeb([...state.events, ...state.tasks].find((e) => e.id === id)?.url);
}
async function openWeb(url) {
  if (/^https:\/\//i.test(url || '')) await shell.openExternal(url);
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
async function completeTask(id) {
  if (state.demo) { act(example, 'moveTask', { id, status: 'Hecha' }); await reload(); return { message: 'Tarea hecha.' }; }
  const source = sources.get(id);
  if (!source) throw new Error('Esa tarea ya no está. Pulsa Actualizar.');
  try { await google().replace(source, markDone(source.ics)); } finally { await reload(); }
  return { message: 'Tarea hecha. También queda marcada en Google Calendar.' };
}
// Expedientes, cobros, jornada...: de momento solo existen en la oficina de ejemplo.
async function officeAction({ action, payload }) {
  if (!state.demo) throw new Error('Esta parte todavía no está conectada.');
  const message = act(example, String(action), payload);
  await reload();
  return { message };
}
// ---------- Listado de MN Program ----------
let chosenMn = null;
async function chooseMn() {
  const res = await dialog.showOpenDialog(win, { title: 'Listado de tareas de MN Program', properties: ['openFile'], filters: [{ name: 'Excel o CSV', extensions: ['xlsx', 'csv'] }] });
  if (res.canceled) return { canceled: true };
  const table = await readMnFile(res.filePaths[0]);
  chosenMn = { file: res.filePaths[0], headers: table.headers };
  return { name: path.basename(chosenMn.file), headers: [...new Set(table.headers.filter(Boolean))], map: guess(table.headers) };
}
async function linkMn(map) {
  if (!chosenMn) throw new Error('Elige antes el archivo.');
  const clean = Object.fromEntries(['title', 'client', 'worker', 'due', 'status'].map((f) => [f, chosenMn.headers.includes(map[f]) ? map[f] : '']));
  if (!clean.title) throw new Error('Elige la columna que dice qué hay que hacer.');
  settings.mn = { file: chosenMn.file, map: clean };
  writeSettings();
  await reload();
  return state.errors.mn ? { error: state.errors.mn } : { message: 'Tareas de MN Program añadidas al panel.' };
}
async function unlinkMn() {
  settings.mn = null;
  writeSettings();
  await reload();
  return { message: 'El listado de MN Program ya no está en el panel. El archivo no se ha tocado.' };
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
    backgroundColor: '#f5f7f8', icon: ICON, title: 'Panel de Oficina',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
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
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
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
  if (calChanged || (mailChanged && calType === 'google')) { sources = new Map(); state = { ...state, events: [], agenda: [], tasks: [], calendars: [] }; }
}

app.commandLine.appendSwitch('lang', 'es-ES'); // fechas y horas en español

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId('es.paneloficina.app');
  app.on('second-instance', showWindow);
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => {});
  app.whenReady().then(() => {
    settings = loadSettings();
    applyAutostart();
    ipcMain.handle('state', () => snapshot());
    ipcMain.handle('refresh', async () => { await refresh(); });
    ipcMain.handle('open-mail', (_e, id) => openMail(String(id)));
    ipcMain.handle('update', () => updates?.install());
    ipcMain.handle('app-password', () => openWeb('https://myaccount.google.com/apppasswords'));
    ipcMain.handle('open-item', (_e, id) => openItem(String(id)));
    const answer = (fn) => async (_e, arg) => { try { return await fn(arg); } catch (err) { return { error: err.message }; } };
    ipcMain.handle('add', answer(addEntry));
    ipcMain.handle('open-calendar', openCalendar);
    ipcMain.handle('name', answer(saveName));
    ipcMain.handle('mn-choose', answer(chooseMn));
    ipcMain.handle('mn-link', answer(linkMn));
    ipcMain.handle('mn-unlink', answer(unlinkMn));
    ipcMain.handle('office', answer(officeAction));
    ipcMain.handle('complete', answer((id) => completeTask(String(id))));
    ipcMain.handle('save', async (_e, input) => {
      try { saveSettings(input); } catch (err) { return { error: err.message }; }
      await reload();
      return { errors: state.errors };
    });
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
    refresh();
    setInterval(refresh, REFRESH_MS);
    setInterval(remind, 60 * 1000);
  });
}
