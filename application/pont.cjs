const { contextBridge, ipcRenderer } = require('electron');
// Les erreurs d'Electron ajoutent un préfixe technique : on ne garde que le message.
const appeler = (canal) => (o) => ipcRenderer.invoke(canal, o).catch((e) => { throw new Error(e.message.replace(/^.*?Error: /, '')); });
contextBridge.exposeInMainWorld('bureau', { imprimer: appeler('imprimer'), pdf: appeler('pdf') });
