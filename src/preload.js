const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('panel', {
  state: () => ipcRenderer.invoke('state'),
  refresh: () => ipcRenderer.invoke('refresh'),
  save: (settings) => ipcRenderer.invoke('save', settings),
  openMail: (id) => ipcRenderer.invoke('open-mail', id),
  openItem: (id) => ipcRenderer.invoke('open-item', id),
  update: () => ipcRenderer.invoke('update'),
  appPassword: () => ipcRenderer.invoke('app-password'),
  add: (entry) => ipcRenderer.invoke('add', entry),
  office: (action, payload) => ipcRenderer.invoke('office', { action, payload }),
  openCalendar: () => ipcRenderer.invoke('open-calendar'),
  setName: (name) => ipcRenderer.invoke('name', name),
  chooseMn: () => ipcRenderer.invoke('mn-choose'),
  linkMn: (map) => ipcRenderer.invoke('mn-link', map),
  unlinkMn: () => ipcRenderer.invoke('mn-unlink'),
  complete: (id) => ipcRenderer.invoke('complete', id),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
});
