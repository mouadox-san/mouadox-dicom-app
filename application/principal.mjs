// Application Windows : démarre le serveur local puis l'affiche dans une fenêtre.
import { app, BrowserWindow, Menu, dialog, ipcMain, shell } from 'electron';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ICI = fileURLToPath(new URL('.', import.meta.url));
let fenetre;
let serveur;
let adresse;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!fenetre) return;
    if (fenetre.isMinimized()) fenetre.restore();
    fenetre.focus();
  });
  app.whenReady().then(demarrer).catch((e) => {
    dialog.showErrorBox('Mouadox DICOM App', `L'application n'a pas pu démarrer : ${e.message}`);
    app.quit();
  });
}

async function demarrer() {
  process.env.VISU_DONNEES = app.getPath('userData');
  process.env.VISU_PORT = '0';
  serveur = await import('../serveur.mjs');
  adresse = await serveur.pret;
  // Aucune autorisation (caméra, position…) n'est utile ici.
  fenetre = new BrowserWindow({
    width: 1400, height: 900, minWidth: 800, minHeight: 600, backgroundColor: '#14171a', show: false, title: 'Mouadox DICOM App',
    webPreferences: { preload: join(ICI, 'pont.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const { webContents } = fenetre;
  webContents.session.setPermissionRequestHandler((_, __, repondre) => repondre(false));
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  webContents.on('will-navigate', (e, url) => { if (!url.startsWith(adresse)) e.preventDefault(); });
  menu();
  fenetre.once('ready-to-show', () => { fenetre.maximize(); fenetre.show(); });
  await fenetre.loadURL(adresse);
}

async function choisirModule() {
  const { canceled, filePaths: [dossier] } = await dialog.showOpenDialog(fenetre, {
    title: 'Dossier du module de segmentation', properties: ['openDirectory'],
  });
  if (canceled) return;
  if (!serveur.choisirModule(dossier)) {
    // Rétablit le dossier précédent.
    serveur.moduleParDefaut();
    dialog.showErrorBox('Segmentation', "Ce dossier ne contient pas le module (python/ avec TotalSegmentator). Le mode d'emploi explique comment l'installer.");
    return;
  }
  writeFileSync(join(app.getPath('userData'), 'segmentation.json'), JSON.stringify({ dossier }));
  const { response } = await dialog.showMessageBox(fenetre, { message: "Module trouvé. Recharger l'application maintenant ? L'examen ouvert sera fermé.", buttons: ['Recharger', 'Plus tard'], cancelId: 1 });
  if (response === 0) fenetre.reload();
}
function menu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Fichier', submenu: [{ label: 'Module de segmentation…', click: choisirModule }, { type: 'separator' }, { role: 'quit', label: 'Quitter' }] },
    { label: 'Affichage', submenu: [{ role: 'togglefullscreen', label: 'Plein écran' }, { role: 'zoomIn', label: 'Agrandir le texte', accelerator: 'Ctrl+Plus' }, { role: 'zoomOut', label: 'Réduire le texte' }, { role: 'resetZoom', label: 'Taille normale' }] },
    { label: 'Aide', submenu: [
      { label: "Mode d'emploi", click: () => shell.openPath(join(process.resourcesPath, 'LISEZMOI.txt')) },
      { label: 'Licences', click: () => shell.openPath(join(process.resourcesPath, 'LICENCES-TIERS.txt')) },
      { label: 'À propos', click: () => dialog.showMessageBox(fenetre, { message: `Mouadox DICOM App ${app.getVersion()}`, detail: 'Version sous développement' }) },
    ] },
  ]));
}

/* ---------- Impression ---------- */
const interne = (e) => { if (!e.senderFrame?.url.startsWith(adresse)) throw new Error('refusé'); };
ipcMain.handle('imprimer', async (e, { largeur, hauteur }) => {
  interne(e);
  return new Promise((ok) => {
    e.sender.print({ printBackground: true, margins: { marginType: 'none' }, pageSize: { width: Math.round(largeur * 1000), height: Math.round(hauteur * 1000) } },
      (fait, raison) => ok(fait ? "Envoyé à l'imprimante." : /cancel/i.test(raison) ? 'Impression annulée.' : `Impression impossible : ${raison}`));
  });
});
ipcMain.handle('pdf', async (e) => {
  interne(e);
  const donnees = await e.sender.printToPDF({ printBackground: true, preferCSSPageSize: true });
  const { canceled, filePath } = await dialog.showSaveDialog(fenetre, { defaultPath: 'planche.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (canceled) return 'Enregistrement annulé.';
  writeFileSync(filePath, donnees);
  return 'PDF enregistré.';
});

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => serveur?.arreterTache());
