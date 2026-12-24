// Serveur local, accessible uniquement depuis cet ordinateur :
// sert le dossier dist et lance la segmentation des organes.
import { createServer } from 'node:http';
import { createReadStream, createWriteStream, existsSync, openSync, closeSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ICI = fileURLToPath(new URL('.', import.meta.url));
const RACINE = join(ICI, process.env.VISU_DIST ?? 'dist');
// L'application installée fournit son dossier de réglages ; sinon, tout reste dans le projet.
const DONNEES = process.env.VISU_DONNEES || '';
const BUREAU = !!DONNEES;
let port = +(process.env.VISU_PORT ?? 5181); // 0 : port libre choisi par Windows
const adresse = () => `http://127.0.0.1:${port}/`;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.json': 'application/json' };
const TAILLE_MAX = 2e9;
const ouvrir = () => process.argv.includes('--ouvrir') && spawn('explorer.exe', [adresse()], { detached: true, stdio: 'ignore' }).unref();

/* ---------- Segmentation ---------- */
let base = '';
let PYTHON = '';
// Dossier du module de segmentation (environnement Python et modèles), facultatif.
export function choisirModule(dossier) {
  base = dossier || '';
  // Python transportable (module fourni) ou environnement virtuel (installation manuelle).
  PYTHON = base && (['', 'Scripts'].map((d) => join(base, 'python', d, 'python.exe')).find(existsSync) ?? '');
  return installe();
}
const installe = () => !!PYTHON && existsSync(PYTHON) && existsSync(join(base, 'python', 'Lib', 'site-packages', 'totalsegmentator'));
const RESULTATS = { organes: 'organes.json', etiquettes: 'etiquettes.raw', surfaces: 'surfaces.bin' };
// Module livré avec l'installateur, ou posé à côté de la version portable ; sinon, celui choisi par l'utilisateur.
export function moduleParDefaut() {
  if (BUREAU) for (const d of [join(ICI, '..'), process.env.PORTABLE_EXECUTABLE_DIR]) if (d && choisirModule(join(d, 'seg'))) return;
  try {
    choisirModule(JSON.parse(readFileSync(BUREAU ? join(DONNEES, 'segmentation.json') : join(ICI, 'segmentation', 'config.json'), 'utf8')).dossier);
  } catch { choisirModule(''); }
}
moduleParDefaut();
// Fichiers temporaires : le dossier du programme peut être en lecture seule.
const espace = () => (BUREAU ? join(DONNEES, 'segmentation') : base);
let tache = null; // une seule segmentation à la fois : { id, dossier, processus, code }

export function arreterTache() {
  const p = tache?.processus;
  if (p && tache.code === undefined) spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' });
}
async function oublierTache() {
  const t = tache;
  if (!t) return;
  arreterTache();
  tache = null;
  await rm(t.dossier, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch((e) => console.error(e.message));
}
function lireMeta(texte) {
  const m = JSON.parse(texte);
  const nombres = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
  const octets = { '<i2': 2, '<u2': 2, '<f4': 4 }[m.type];
  if (!octets || !nombres(m.dimensions, 3) || !nombres(m.spacing, 3) || !nombres(m.origin, 3) || !nombres(m.direction, 9)
    || !m.dimensions.every((d) => Number.isInteger(d) && d > 0) || !['CT', 'MR'].includes(m.modalite)) throw new Error('description du volume invalide');
  const taille = m.dimensions.reduce((a, b) => a * b, octets);
  if (taille > TAILLE_MAX) throw new Error('volume trop grand');
  const { type, dimensions, spacing, origin, direction, modalite } = m;
  return { meta: { type, dimensions, spacing, origin, direction, modalite, rapide: !!m.rapide }, taille };
}
async function lancer(req) {
  const { meta, taille } = lireMeta(decodeURIComponent(req.headers['x-volume'] ?? ''));
  await oublierTache();
  const id = randomUUID();
  const dossier = join(espace(), 'travail', id);
  const t = { id, dossier, processus: null, code: undefined };
  tache = t;
  try {
    await mkdir(dossier, { recursive: true });
    await mkdir(join(espace(), 'tmp'), { recursive: true });
    let recu = 0;
    const compteur = new Transform({ transform(b, _, ok) { recu += b.length; ok(recu > taille ? new Error('trop de données') : null, b); } });
    await pipeline(req, compteur, createWriteStream(join(dossier, 'volume.raw')));
    if (recu !== taille) throw new Error('volume incomplet');
    await writeFile(join(dossier, 'meta.json'), JSON.stringify(meta));
    if (tache !== t) throw new Error('segmentation annulée');
  } catch (e) {
    if (tache === t) await oublierTache();
    throw e;
  }
  const journal = openSync(join(espace(), 'dernier-journal.txt'), 'w');
  t.processus = spawn(PYTHON, [join(ICI, 'segmentation', 'segmenter.py'), dossier, join(base, 'modeles'), join(espace(), 'reglages')], {
    stdio: ['ignore', journal, journal], windowsHide: true, cwd: dossier, env: { ...process.env, PYTHONUTF8: '1', PYTHONNOUSERSITE: '1', PYTHONDONTWRITEBYTECODE: '1', PYTHONHOME: undefined, PYTHONPATH: undefined, TMP: join(espace(), 'tmp'), TEMP: join(espace(), 'tmp') },
  });
  closeSync(journal);
  t.processus.on('exit', (code) => { t.code = code ?? 1; });
  t.processus.on('error', () => { t.code = 1; });
  return { id };
}
/* ---------- Impression DICOM ---------- */
const REGLAGES = BUREAU ? join(DONNEES, 'impression.json') : join(ICI, 'impression', 'config.json');
const IMPRIMER = join(ICI, 'impression', 'imprimer', 'imprimer.exe'); // version autonome, sans Python
const DEFAUT = { nom: '', ip: '', port: 104, aeImprimante: '', aeLocal: 'VISUALISEUR', dpi: 300, support: '', destination: '', lissage: '', densiteMax: 0 };
const FILMS = ['8INX10IN', '10INX12IN', '11INX14IN', '14INX17IN', 'A4', 'A3'];
let impression = false; // un seul envoi à la fois
const imprimable = () => existsSync(IMPRIMER) || !!PYTHON && existsSync(PYTHON) && existsSync(join(base, 'python', 'Lib', 'site-packages', 'pynetdicom'));
const lireReglages = async () => ({ ...DEFAUT, ...JSON.parse(await readFile(REGLAGES, 'utf8').catch(() => '{}')) });
function verifierReglages(o) {
  const t = (x) => String(x ?? '').trim();
  const r = {
    nom: t(o.nom).slice(0, 60), ip: t(o.ip), port: +o.port, aeImprimante: t(o.aeImprimante), aeLocal: t(o.aeLocal), dpi: +o.dpi,
    support: t(o.support), destination: t(o.destination), lissage: t(o.lissage), densiteMax: +o.densiteMax || 0,
  };
  const exiger = (ok, m) => { if (!ok) throw new Error(m); };
  exiger(/^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/.test(r.ip), "Adresse IP ou nom de l'imprimante invalide.");
  exiger(!/^[\d.]+$/.test(r.ip) || (r.ip.split('.').length === 4 && r.ip.split('.').every((x) => x !== '' && +x < 256)), 'Adresse IP invalide.');
  exiger(Number.isInteger(r.port) && r.port > 0 && r.port < 65536, 'Port invalide (1 à 65535).');
  for (const a of [r.aeImprimante, r.aeLocal]) exiger(/^[\x21-\x5B\x5D-\x7E ]{1,16}$/.test(a), 'AE Title invalide : 1 à 16 caractères, sans accent.');
  exiger(Number.isInteger(r.dpi) && r.dpi >= 100 && r.dpi <= 600, 'Résolution invalide (100 à 600 dpi).');
  exiger(['', 'BLUE FILM', 'CLEAR FILM', 'PAPER'].includes(r.support) && ['', 'MAGAZINE', 'PROCESSOR'].includes(r.destination)
    && ['', 'NONE', 'REPLICATE', 'BILINEAR', 'CUBIC'].includes(r.lissage), 'Réglage inconnu.');
  exiger(Number.isInteger(r.densiteMax) && r.densiteMax >= 0 && r.densiteMax <= 400, 'Densité maximale invalide (0 à 400).');
  return r;
}
async function lireCorps(req, max) {
  const l = [];
  let n = 0;
  for await (const b of req) { n += b.length; if (n > max) throw new Error('trop de données'); l.push(b); }
  return Buffer.concat(l).toString('utf8');
}
function lirePlanche(texte) {
  const p = JSON.parse(texte);
  const entier = (x, max) => Number.isInteger(x) && x > 0 && x <= max;
  if (!entier(p.pages, 60) || !entier(p.largeur, 12000) || !entier(p.hauteur, 12000) || !entier(p.copies, 20)
    || !FILMS.includes(p.film) || !['PORTRAIT', 'LANDSCAPE'].includes(p.orientation)) throw new Error('planche invalide');
  const { pages, largeur, hauteur, copies, film, orientation } = p;
  return { pages, largeur, hauteur, copies, film, orientation, noir: !!p.noir };
}
async function parlerImprimante(action, reglages, req) {
  if (!imprimable()) throw new Error("Le module d'impression DICOM n'est pas installé.");
  if (impression) throw new Error('Un envoi est déjà en cours.');
  impression = true;
  const dossier = join(base && !BUREAU ? join(base, 'travail') : tmpdir(), `visualiseur-impression-${randomUUID()}`);
  try {
    await mkdir(dossier, { recursive: true });
    await writeFile(join(dossier, 'reglages.json'), JSON.stringify(reglages));
    if (req) {
      const p = lirePlanche(decodeURIComponent(req.headers['x-planche'] ?? ''));
      const taille = p.pages * p.largeur * p.hauteur;
      if (taille > TAILLE_MAX) throw new Error('planche trop grande');
      let recu = 0;
      const compteur = new Transform({ transform(b, _, ok) { recu += b.length; ok(recu > taille ? new Error('trop de données') : null, b); } });
      await pipeline(req, compteur, createWriteStream(join(dossier, 'pages.raw')));
      if (recu !== taille) throw new Error('planche incomplète');
      await writeFile(join(dossier, 'planche.json'), JSON.stringify(p));
    }
    return await new Promise((ok) => {
      const seul = existsSync(IMPRIMER);
      const p = spawn(seul ? IMPRIMER : PYTHON, [...(seul ? [] : [join(ICI, 'impression', 'imprimer.py')]), action, dossier], { windowsHide: true, env: { ...process.env, PYTHONUTF8: '1', PYTHONNOUSERSITE: '1', PYTHONDONTWRITEBYTECODE: '1' } });
      let sortie = '';
      p.stdout.on('data', (b) => { sortie += b; });
      p.stderr.on('data', (b) => process.stderr.write(b));
      p.on('error', () => ok({ ok: false, message: "le module d'impression n'a pas démarré" }));
      p.on('close', () => { try { ok(JSON.parse(sortie)); } catch { ok({ ok: false, message: "le module d'impression s'est arrêté" }); } });
    });
  } finally {
    impression = false;
    await rm(dossier, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch((e) => console.error(e.message));
  }
}
async function apiImpression(req, json, action) {
  try {
    if (req.method === 'GET') return json(200, { disponible: imprimable(), reglages: await lireReglages() });
    if (action === 'reglages') {
      const r = verifierReglages(JSON.parse(await lireCorps(req, 10000)));
      await writeFile(REGLAGES, JSON.stringify(r, null, 2));
      return json(200, { ok: true, reglages: r });
    }
    if (action === 'tester') return json(200, await parlerImprimante('tester', verifierReglages(JSON.parse(await lireCorps(req, 10000)))));
    if (action === 'envoyer') return json(200, await parlerImprimante('envoyer', verifierReglages(await lireReglages()), req));
    return json(404, { ok: false, message: 'introuvable' });
  } catch (e) { return json(400, { ok: false, message: e.message }); }
}
async function api(req, res, chemin) {
  const json = (code, o) => res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(o));
  if (chemin.startsWith('/api/imprimante')) return apiImpression(req, json, chemin.split('/')[3]);
  if (chemin === '/api/disponible') return json(200, { disponible: installe() });
  if (chemin === '/api/segmenter' && req.method === 'POST') {
    if (!installe()) return json(503, { erreur: "Le module de segmentation n'est pas installé." });
    try { return json(200, await lancer(req)); } catch (e) { return json(400, { erreur: e.message }); }
  }
  const [, , action, id] = chemin.split('/');
  if (!tache || id !== tache.id) return json(404, { erreur: 'segmentation inconnue' });
  if (action === 'annuler' && req.method === 'POST') { await oublierTache(); return json(200, {}); }
  if (action === 'etat') {
    const texte = await readFile(join(tache.dossier, 'etat.txt'), 'utf8').catch(() => '');
    if (texte.startsWith('erreur:')) return json(200, { erreur: texte.slice(7) });
    if (tache?.code) return json(200, { erreur: 'le programme de segmentation s\'est arrêté (mémoire insuffisante ?)' });
    return json(200, { pret: texte === 'pret' && tache?.code === 0, texte });
  }
  if (Object.hasOwn(RESULTATS, action)) {
    const f = join(tache.dossier, RESULTATS[action]);
    const { size } = await stat(f);
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': size, 'Cache-Control': 'no-store' });
    return pipeline(createReadStream(f), res);
  }
  return json(404, { erreur: 'introuvable' });
}

/* ---------- Serveur ---------- */
const serveur = createServer(async (req, res) => {
  try {
    // Refuse les requêtes venant d'un autre site ouvert dans le navigateur.
    const { host, origin } = req.headers;
    if (host !== `127.0.0.1:${port}` || (origin && origin !== `http://${host}`)) return res.writeHead(403).end();
    const chemin = decodeURIComponent(new URL(req.url, adresse()).pathname);
    if (chemin.startsWith('/api/')) return await api(req, res, chemin);
    const f = normalize(join(RACINE, chemin === '/' ? 'index.html' : chemin));
    if (!f.startsWith(RACINE + sep)) throw new Error('hors du dossier');
    const contenu = await readFile(f);
    res.writeHead(200, { 'Content-Type': TYPES[extname(f)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(contenu);
  } catch {
    if (res.headersSent) res.destroy(); else res.writeHead(404).end('Introuvable');
  }
});
// Se résout avec l'adresse quand le serveur est prêt.
export const pret = new Promise((ok, ko) => {
  serveur.on('error', (e) => {
    if (BUREAU) ko(e);
    else if (e.code === 'EADDRINUSE') { console.log('Le visualiseur est deja lance.'); ouvrir(); } else throw e;
  });
  serveur.listen(port, '127.0.0.1', () => {
    ({ port } = serveur.address());
    if (!BUREAU) console.log(`Mouadox DICOM App : ${adresse()}\nFerme cette fenetre pour l'arreter.`);
    ouvrir();
    ok(adresse());
  });
});
if (!BUREAU) for (const s of ['SIGINT', 'SIGHUP', 'SIGTERM']) process.on(s, () => { arreterTache(); process.exit(0); });
