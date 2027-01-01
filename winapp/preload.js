'use strict';
/* The page sees window.pbNative only: saving files and the PLC link. No Node access in the page. */
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pbNative', {
  app: 'Plant Builder 2D for Windows',
  saveFile: (name, data) => ipcRenderer.invoke('pb:save', name, data),
  reveal: (p) => ipcRenderer.invoke('pb:reveal', p),
  connect: (cfg) => ipcRenderer.invoke('pb:connect', cfg),
  disconnect: () => ipcRenderer.invoke('pb:disconnect'),
  exchange: (values) => ipcRenderer.invoke('pb:exchange', values),
  plcsimInstances: () => ipcRenderer.invoke('pb:plcsim-list'),
  plcsimCmd: (c) => ipcRenderer.invoke('pb:plcsim-cmd', c),
  info: () => ipcRenderer.invoke('pb:info'),
  tia: (job) => ipcRenderer.invoke('pb:tia', job),
  twincat: (job) => ipcRenderer.invoke('pb:tc', job),
  mirror: (m) => ipcRenderer.invoke('pb:mirror', m),
  log: (m) => ipcRenderer.invoke('pb:log', m),
  codesys: (job) => ipcRenderer.invoke('pb:cds', job),
  aiKey: (q) => ipcRenderer.invoke('pb:ai-key', q),
  aiLogin: () => ipcRenderer.invoke('pb:ai-login'),
  aiLogout: () => ipcRenderer.invoke('pb:ai-logout'),
  aiModels: (q) => ipcRenderer.invoke('pb:ai-models', q),
  aiChat: (req) => ipcRenderer.invoke('pb:ai-chat', req),
  onMenu: (fn) => ipcRenderer.on('pb:menu', (e, what) => fn(what)),
  onTiaProgress: (fn) => ipcRenderer.on('pb:tia-progress', (e, s) => fn(s)),
});
