import * as cs from '@cornerstonejs/core';
import * as cst from '@cornerstonejs/tools';
import { init as initChargeur, wadouri } from '@cornerstonejs/dicom-image-loader';
import { lireSeries } from './dicom.js';
import { NOMS_MESURES, OUTILS, PRESETS, REPERE, activer, creerGroupe, directions, nb } from './outils.js';
import { listeRendus } from './rendu3d.js';
import * as sgm from './segmentation.js';
import { ORDRE_GROUPES } from './organes-noms.js';
import { installerPlanche, viderPlanche } from './planche.js';
import * as vol from './volume.js';

const $ = (id) => document.getElementById(id);
const vueEl = $('vue');
const VUE = 'vue';
const MOTEUR = 'moteur';
const GROUPE = 'groupe';
let vue;
let groupe;
let series = [];
let serie = null; // série affichée
let ids = [];
let idx = 0;
let outil = cst.WindowLevelTool.toolName;
let minuterie = null;
let jeton = 0; // invalide les chargements dépassés
let ouverture = 0;
let enVolume = false; // trois plans et 3D affichés
let voiVolume = null;
let segAffichee = null; // organes superposés aux vues
let segEnCours = false;
let segDisponible = false;
const serieDe = new Map(); // mesure -> série, pour les plans reconstruits

/* ---------- Messages ---------- */
let finMessage;
function message(texte, duree = 0) {
  clearTimeout(finMessage);
  $('message').textContent = texte;
  $('message').hidden = !texte;
  if (duree) finMessage = setTimeout(() => message(''), duree);
}

/* ---------- Démarrage ---------- */
async function demarrer() {
  // Toujours la pleine résolution, même pendant une rotation 3D.
  await cs.init({ rendering: { lossyDownsampling: { interactive: false, final: false } } });
  initChargeur({ maxWebWorkers: Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) >> 1)) });
  cst.init();
  for (const T of [...OUTILS.map((o) => o[1]), cst.StackScrollTool, cst.CrosshairsTool, cst.TrackballRotateTool]) cst.addTool(T);

  const moteur = new cs.RenderingEngine(MOTEUR);
  moteur.enableElement({ viewportId: VUE, type: cs.Enums.ViewportType.STACK, element: vueEl });
  vue = moteur.getViewport(VUE);

  groupe = creerGroupe(GROUPE);
  groupe.addViewport(VUE, MOTEUR);
  activer(groupe, outil);
  choisirOutil(outil);

  // Un réglage fait à la souris n'est plus un préréglage.
  let avant;
  vueEl.addEventListener('pointerdown', () => { avant = serie && JSON.stringify(vue.getProperties().voiRange); }, true);
  addEventListener('pointerup', () => {
    if (avant && avant !== JSON.stringify(vue.getProperties().voiRange)) $('preset').value = 'libre';
    avant = null;
  }, true);
  vueEl.addEventListener('contextmenu', (e) => e.preventDefault());
  vueEl.addEventListener(cs.Enums.Events.STACK_NEW_IMAGE, () => {
    idx = vue.getCurrentImageIdIndex();
    infos();
  });
  vueEl.addEventListener(cs.Enums.Events.VOI_MODIFIED, infos);
  vueEl.addEventListener(cs.Enums.Events.CAMERA_MODIFIED, infos);
  const E = cst.Enums.Events;
  for (const ev of [E.ANNOTATION_COMPLETED, E.ANNOTATION_MODIFIED, E.ANNOTATION_REMOVED]) {
    cs.eventTarget.addEventListener(ev, planifierMesures);
  }
  new ResizeObserver(() => moteur.resize(true, true)).observe(vueEl);
}

// Une position vide dans le fichier fait échouer la bibliothèque sans message, et l'image
// précédente resterait affichée. On fournit alors une géométrie neutre.
const coupeDe = new Map(); // imageId -> en-tête
let lecturePlan = false;
cs.metaData.addProvider((type, imageId) => {
  if (type !== 'imagePlaneModule' || lecturePlan || !coupeDe.has(imageId)) return undefined;
  const { geometrie, pasConnu } = coupeDe.get(imageId);
  if (geometrie && pasConnu) return undefined;
  lecturePlan = true;
  try {
    const plan = cs.metaData.get(type, imageId);
    return plan && {
      ...plan,
      ...(!geometrie && { imagePositionPatient: [0, 0, 0], imageOrientationPatient: [1, 0, 0, 0, 1, 0], rowCosines: [1, 0, 0], columnCosines: [0, 1, 0] }),
      // Taille des pixels inconnue : les mesures doivent rester en pixels, jamais en mm.
      ...(!pasConnu && { rowPixelSpacing: 1, columnPixelSpacing: 1, usingDefaultValues: true }),
    };
  } finally { lecturePlan = false; }
}, 10000);

// Vérifie que l'image à l'écran est bien celle du fichier demandé ; sinon l'écran est vidé.
function controlerImage() {
  const im = cs.cache.getImage(vue.getCurrentImageId());
  const vu = vue.getImageData();
  const px = im?.voxelManager?.getScalarData();
  const ecran = vu?.imageData?.getPointData().getScalars().getData();
  let bon = !!px && !!ecran && vu.dimensions[0] === im.columns && vu.dimensions[1] === im.rows && ecran.length === px.length;
  for (let k = 0; bon && k < 200; k++) {
    const i = Math.floor((k * px.length) / 200);
    bon = ecran[i] === px[i];
  }
  if (bon) return;
  vue.removeAllActors();
  vue.render();
  throw new Error("l'image n'a pas pu être préparée");
}

/* ---------- Outils ---------- */
function choisirOutil(nom) {
  if (enVolume) vol.choisirOutilVolume(nom);
  else {
    cst.cancelActiveManipulations(vueEl); // termine un tracé resté en cours
    activer(groupe, nom, outil);
    outil = nom;
  }
  marquerOutil(nom);
}
function marquerOutil(nom) {
  for (const b of $('outils').children) b.setAttribute('aria-pressed', b.dataset.outil === nom);
}
for (const [nom, T, touche] of [['Repère', cst.CrosshairsTool, 'C'], ...OUTILS]) {
  const b = document.createElement('button');
  b.textContent = nom;
  b.title = `${nom} (${touche})`;
  b.dataset.outil = T.toolName;
  b.onclick = () => choisirOutil(T.toolName);
  $('outils').append(b);
}
$('outils').firstChild.hidden = true;

/* ---------- Ouverture ---------- */
async function ouvrir(fichiers) {
  if (!fichiers.length) return;
  const mien = ++ouverture;
  message('Lecture des fichiers…');
  const r = await lireSeries(fichiers, (n, total) => {
    if (mien === ouverture && (n % 25 === 0 || n === total)) message(`Lecture des fichiers : ${n} / ${total}`);
  });
  if (mien !== ouverture) return;
  if (!r.series.length) {
    message('Aucune image DICOM trouvée dans ce dossier. Choisis le dossier qui contient les fichiers IMG ou .dcm.', 7000);
    return;
  }
  jeton++;
  quitterVolume();
  arreter();
  const perdus = viderPlanche(); // évite de mélanger deux examens
  for (const a of [...mesures()]) cst.annotation.state.removeAnnotation(a.annotationUID);
  if (segAffichee) sgm.retirer(segAffichee, vol.plans(), vol.vue3D());
  segAffichee = null;
  sgm.annuler();
  for (const x of series) if (x.seg) sgm.oublier(x.seg);
  vol.oublierVolume();
  serieDe.clear();
  cs.cache.purgeCache();
  wadouri.dataSetCacheManager.purge();
  // Ne pas appeler fileManager.purge() : il remet la numérotation à zéro, et des images
  // de l'examen précédent réapparaîtraient sous les mêmes identifiants.
  for (const x of series) for (const f of x.fichiers) wadouri.fileManager.remove(f);
  series = r.series;
  for (const s of series) {
    s.fichiers = [];
    s.ids = s.coupes.flatMap((c) => {
      const id = wadouri.fileManager.add(c.fichier);
      s.fichiers.push(+id.split(':')[1]);
      const liste = c.images > 1 ? Array.from({ length: c.images }, (_, i) => `${id}?frame=${i + 1}`) : [id];
      return liste.map((imageId) => ({ imageId, coupe: c }));
    });
  }
  coupeDe.clear();
  for (const s of series) for (const i of s.ids) coupeDe.set(i.imageId, i.coupe);
  listerMesures();
  await afficher(series.reduce((a, b) => (b.ids.length > a.ids.length ? b : a)));
  const notes = [r.ignores && `${r.ignores} fichier(s) sans image ignoré(s).`, perdus && 'La planche du précédent examen a été vidée.'].filter(Boolean);
  if (notes.length) message(notes.join(' '), 4000);
}

async function afficher(s, position = Math.floor(s.ids.length / 2)) {
  quitterVolume();
  const mien = ++jeton;
  arreter();
  serie = s;
  ids = s.ids;
  idx = position;
  $('accueil').hidden = true;
  listerSeries();
  $('coupe').max = ids.length;
  $('coupe').disabled = $('lecture').disabled = ids.length < 2;
  $('reconstruire').hidden = !!s.radio;
  $('reconstruire').disabled = $('ajouterPlanche').disabled = $('voirPlanche').disabled = false;
  remplirPresets();
  message('Chargement…');
  try {
    await vue.setStack(ids.map((i) => i.imageId), idx);
    if (mien !== jeton) return;
    controlerImage();
    vue.resetProperties();
    appliquerPreset($('preset').value);
    vue.resetCamera();
    vue.setViewPresentation({ rotation: 0, flipHorizontal: false, flipVertical: false });
    vue.render();
    message('');
    infos();
    precharger(mien);
  } catch (e) {
    console.error(e);
    if (mien === jeton) message(`Cette série n'a pas pu être affichée : ${e?.message ?? e?.error?.message ?? 'erreur inconnue'}`);
  }
}

// Charge les coupes voisines d'abord, pour un défilement fluide.
async function precharger(mien, progression) {
  const centre = idx;
  const ordre = ids.map((x, i) => [Math.abs(i - centre), x.imageId]).sort((a, b) => a[0] - b[0]);
  let n = 0;
  let faits = 0;
  let echecs = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (n < ordre.length && mien === jeton) {
      const id = ordre[n++][1];
      if (cs.cache.getBytesAvailable() < 50e6) { echecs++; return; }
      try { await cs.imageLoader.loadAndCacheImage(id); } catch (e) { echecs++; console.warn('Coupe illisible', e); }
      progression?.(++faits, ordre.length);
    }
  }));
  return echecs;
}

/* ---------- Trois plans et 3D ---------- */
async function entrerVolume() {
  if (!serie || enVolume) return false;
  const frein = vol.empechement(serie);
  if (frein) { message(frein, 7000); return false; }
  arreter();
  cst.cancelActiveManipulations(vueEl);
  const mien = ++jeton;
  $('reconstruire').disabled = true;
  try {
    message('Chargement du volume…');
    const echecs = await precharger(mien, (n, t) => { if (mien === jeton && n % 20 === 0) message(`Chargement du volume : ${n} / ${t}`); });
    if (mien !== jeton) return false;
    if (echecs) throw new Error('certaines coupes sont illisibles ou la mémoire est insuffisante');
    remplirRendus();
    const { voiRange, invert } = vue.getProperties();
    voiVolume = voiRange;
    $('projection').value = 'aucune';
    $('epaisseur').disabled = true;
    $('scene').classList.add('volume');
    if (segAffichee && segAffichee !== serie.seg) {
      sgm.retirer(segAffichee, vol.plans(), vol.vue3D());
      segAffichee = null;
    }
    const pret = await vol.ouvrirVolume({
      conteneur: $('plans'), serie, voiRange, fenetre: fenetreExamen(), invert, rendu: $('rendu').value,
      valide: () => mien === jeton,
      changementVoi: (v) => { voiVolume = v; accorderPreset(v); },
    });
    if (!pret) return false;
    enVolume = true;
    basculer();
    marquerOutil(REPERE);
    message('');
    if (serie.seg) montrerOrganes();
    return true;
  } catch (e) {
    console.error(e);
    if (mien === jeton) {
      vol.fermerVolume();
      $('scene').classList.remove('volume');
      message(`La reconstruction a échoué : ${e?.message ?? 'erreur inconnue'}.`, 8000);
    }
    return false;
  } finally {
    if (mien === jeton) $('reconstruire').disabled = false;
  }
}
function quitterVolume() {
  vol.fermerVolume();
  $('scene').classList.remove('volume');
  if (!enVolume) return;
  enVolume = false;
  basculer();
  marquerOutil(outil);
  if (voiVolume) vue.setProperties({ voiRange: voiVolume });
  vue.render();
  infos();
}
function basculer() {
  $('reconstruire').textContent = enVolume ? 'Retour aux coupes' : '3 plans et 3D';
  $('outils').firstChild.hidden = !enVolume;
  $('barre2d').hidden = $('tourner').hidden = $('miroir').hidden = enVolume;
  $('barre3d').hidden = !enVolume;
  if (!enVolume) afficherCotes(false);
  listerOrganes();
}
function remplirRendus() {
  $('rendu').replaceChildren(...listeRendus(serie.modalite).map(([n, v]) => new Option(n, v)));
}
/* ---------- Comparaison droite / gauche ---------- */
const reglagesCotes = () => ({ plan: $('cotePlan').value, champ: +$('coteChamp').value, lie: $('coteLie').checked });
let enCotes = false;
function afficherCotes(oui) {
  enCotes = oui;
  $('comparer').textContent = oui ? 'Retour aux 3 plans' : 'Comparer droite / gauche';
  $('barreCotes').hidden = !oui;
  $('blocRendu').hidden = $('blocSeg').hidden = oui;
  if (!oui) $('blocSeg').hidden = !segDisponible;
  $('outils').firstChild.hidden = oui || !enVolume;
}
function comparer() {
  if (!enVolume) return;
  if (enCotes) {
    vol.quitterCotes();
    afficherCotes(false);
    choisirOutil(REPERE);
  } else {
    afficherCotes(true); // d'abord : la barre change la hauteur des vues
    vol.comparerCotes(reglagesCotes());
    marquerOutil(cst.WindowLevelTool.toolName);
  }
}
/* ---------- Organes ---------- */
async function segmenter() {
  if (segEnCours) { sgm.annuler(); return; }
  if (!enVolume) return;
  const s = serie;
  const examen = ouverture;
  segEnCours = true;
  $('segmenter').textContent = 'Annuler';
  $('precision').disabled = true;
  try {
    const seg = await sgm.segmenter(s, $('precision').value === 'rapide', (t) => { $('segEtat').textContent = t; }, () => examen === ouverture);
    $('segEtat').textContent = '';
    if (!seg) return;
    if (!seg.organes.length) { message('Aucun organe reconnu dans cet examen.', 6000); return; }
    if (s.seg) {
      if (segAffichee === s.seg) { sgm.retirer(s.seg, vol.plans(), vol.vue3D()); segAffichee = null; }
      sgm.oublier(s.seg);
    }
    s.seg = seg;
    if (enVolume && serie === s) montrerOrganes();
    else message('Les organes sont prêts : ouvre « 3 plans et 3D » pour les voir.', 6000);
  } catch (e) {
    console.error(e);
    $('segEtat').textContent = '';
    if (examen === ouverture) message(`La segmentation a échoué : ${e.message}.`, 10000);
  } finally {
    segEnCours = false;
    $('segmenter').textContent = 'Segmenter les organes';
    $('precision').disabled = false;
  }
}
function montrerOrganes() {
  if (segAffichee !== serie.seg) {
    sgm.montrer(serie.seg, serie, vol.plans(), vol.vue3D());
    segAffichee = serie.seg;
  }
  if (![...$('rendu').options].some((o) => o.value === 'organes')) $('rendu').add(new Option('Organes segmentés', 'organes'), 0);
  $('rendu').value = 'organes';
  changerRendu();
  listerOrganes();
}
function changerRendu() {
  if (segAffichee) sgm.activer3D(segAffichee, $('rendu').value === 'organes');
  vol.rendu3D($('rendu').value);
}
function voirOrganes(liste, visible) {
  sgm.rendreVisible(serie.seg, liste, visible, vol.plans());
  vol.rendreVolume();
  listerOrganes();
}
function listerOrganes() {
  const seg = enVolume && serie?.seg;
  $('blocOrganes').hidden = !seg;
  if (!seg) return;
  $('noteOrganes').textContent = `Précision ${seg.rapide ? '3 mm' : '1,5 mm'}. Contours automatiques, à vérifier. * : structure coupée par le bord de l'examen, volume partiel.`;
  const ouverts = new Set([...$('organes').querySelectorAll('details[open]')].map((d) => d.dataset.nom));
  const premier = !$('organes').childElementCount;
  $('organes').replaceChildren(...ORDRE_GROUPES.flatMap((g) => {
    const liste = seg.organes.filter((o) => o.groupe === g);
    if (!liste.length) return [];
    const d = document.createElement('details');
    d.dataset.nom = g;
    d.open = premier ? g === ORDRE_GROUPES[0] : ouverts.has(g);
    const titre = document.createElement('summary');
    const tout = document.createElement('input');
    tout.type = 'checkbox';
    tout.checked = liste.every((o) => o.visible);
    tout.indeterminate = !tout.checked && liste.some((o) => o.visible);
    tout.setAttribute('aria-label', `Afficher : ${g}`);
    tout.onchange = () => voirOrganes(liste, tout.checked);
    titre.append(tout, ` ${g} (${liste.length})`);
    d.append(titre, ...liste.map((o) => {
      const l = document.createElement('label');
      l.className = 'organe';
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = o.visible;
      c.onchange = () => voirOrganes([o], c.checked);
      const pastille = document.createElement('i');
      pastille.style.background = `rgb(${o.couleur})`;
      const ml = document.createElement('small');
      ml.textContent = `${nb(o.ml, o.ml < 10 ? 1 : 0)} mL${o.partiel ? ' *' : ''}`;
      ml.title = `Intensité moyenne ${nb(o.moyenne)}${serie.modalite === 'CT' ? ' HU' : ''}`;
      const nom = document.createElement('span');
      nom.textContent = o.titre;
      l.append(c, pastille, nom, ml);
      return l;
    }));
    return [d];
  }));
}
function exporterOrganes() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([sgm.csv(serie.seg, serie.modalite === 'CT' ? 'HU' : '')], { type: 'text/csv' }));
  a.download = 'volumes-organes.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function projeter() {
  const mode = $('projection').value;
  $('epaisseur').disabled = mode === 'aucune';
  $('mm').textContent = `${$('epaisseur').value} mm`;
  vol.projeter(mode, +$('epaisseur').value);
}

/* ---------- Navigation ---------- */
async function allerA(i) {
  if (!ids.length) return;
  i = Math.max(0, Math.min(ids.length - 1, i));
  try {
    await vue.setImageIdIndex(i);
    controlerImage();
  } catch (e) {
    console.error(e);
    message(`La coupe ${i + 1} est illisible.`, 3000);
  }
}
function arreter() {
  clearTimeout(minuterie);
  minuterie = null;
  $('lecture').textContent = 'Lecture';
}
function lecture() {
  if (minuterie) return arreter();
  if (ids.length < 2) return;
  $('lecture').textContent = 'Pause';
  const pas = async () => {
    const t = performance.now();
    await allerA((idx + 1) % ids.length);
    if (minuterie) minuterie = setTimeout(pas, Math.max(0, 1000 / +$('ips').value - (performance.now() - t)));
  };
  minuterie = setTimeout(pas, 0);
}

/* ---------- Fenêtrage ---------- */
function remplirPresets() {
  const sel = $('preset');
  sel.replaceChildren(new Option("Celle de l'examen", 'defaut'));
  if (ids[idx]?.coupe.lut) sel.add(new Option('Courbe du fabricant', 'lut'), 0); // table VOI LUT du fichier
  sel.value = sel.options[0].value;
  if (serie?.modalite === 'CT') for (const [n, [l, c]] of Object.entries(PRESETS)) sel.add(new Option(`${n} (${l} / ${c})`, n));
  else sel.add(new Option('Automatique', 'auto'));
  sel.add(new Option('Personnalisée', 'libre'));
}
// Fenêtre inscrite dans le fichier ; à défaut, calculée en écartant les 1 % de valeurs extrêmes.
function fenetreExamen(calculee = false) {
  const { coupe, imageId } = ids[idx];
  if (!calculee && coupe.centre != null && coupe.largeur >= 1) return cs.utilities.windowLevel.toLowHighRange(coupe.largeur, coupe.centre);
  const im = cs.cache.getImage(imageId);
  if (!im) return vue.getProperties().voiRange;
  const f = im.preScale?.scaled ? (v) => v : (v) => v * (im.slope ?? 1) + (im.intercept ?? 0);
  const px = im.getPixelData();
  const pas = Math.max(1, Math.floor(px.length / 20000));
  const tri = Float32Array.from({ length: Math.floor(px.length / pas) }, (_, i) => px[i * pas]).sort();
  const bas = f(tri[Math.floor(tri.length * 0.01)]);
  return { lower: bas, upper: Math.max(f(tri[Math.floor(tri.length * 0.99)]), bas + 1) };
}
function appliquerPreset(nom) {
  if (!serie || nom === 'libre') return;
  if (nom === 'lut') {
    vue.setProperties({ useVOILUTSequence: true });
    vue.render();
    $('preset').value = nom;
    return;
  }
  const range = nom === 'defaut' || nom === 'auto' ? fenetreExamen(nom === 'auto') : cs.utilities.windowLevel.toLowHighRange(...PRESETS[nom]);
  if (enVolume) vol.reglerVoi(range);
  else {
    vue.setProperties({ useVOILUTSequence: false, voiRange: range });
    vue.render();
  }
  $('preset').value = nom;
}

/* ---------- Textes sur l'image ---------- */
const jour = (d) => (/^\d{8}$/.test(d) ? `${d.slice(6)}/${d.slice(4, 6)}/${d.slice(0, 4)}` : d);

function accorderPreset(v) {
  const { windowWidth: l, windowCenter: c } = cs.utilities.windowLevel.toWindowLevel(v.lower, v.upper);
  const nom = $('preset').value;
  const d = fenetreExamen(nom === 'auto');
  const ref = nom === 'defaut' || nom === 'auto' ? cs.utilities.windowLevel.toWindowLevel(d.lower, d.upper) : PRESETS[nom] && { windowWidth: PRESETS[nom][0], windowCenter: PRESETS[nom][1] };
  if (ref && (Math.abs(ref.windowWidth - l) > 1 || Math.abs(ref.windowCenter - c) > 1)) $('preset').value = 'libre';
}

const sensRadio = (c) => (c.orientation ? null : c.sens);
const orientee = (c) => !!c.orientation || c.sens.length === 2;
function infos() {
  if (!serie || !ids[idx]) return;
  const { coupe } = ids[idx];
  const cache = $('masquer').checked;
  $('hg').textContent = [cache ? 'Identité masquée' : coupe.patient, cache ? '' : coupe.patientId, cache ? '' : coupe.etablissement].filter(Boolean).join('\n');
  $('hd').textContent = [cache ? '' : jour(coupe.date), coupe.etude, coupe.serie, coupe.modalite].filter(Boolean).join('\n');
  const pos = coupe.profondeur;
  $('bg').textContent = [
    coupe.radio ? (ids.length > 1 ? `Image ${idx + 1} / ${ids.length}` : '') : `Coupe ${idx + 1} / ${ids.length}`,
    coupe.radio && coupe.incidence ? `Incidence ${coupe.incidence}` : '',
    coupe.radio && coupe.cote ? `Côté ${coupe.cote}` : '',
    pos != null ? `Position ${nb(pos, 2)} mm` : '',
    coupe.epaisseur ? `Épaisseur ${nb(coupe.epaisseur, 2)} mm` : '',
    coupe.kv ? `${nb(coupe.kv)} kV${coupe.radio && coupe.mas ? `, ${nb(coupe.mas, 1)} mAs` : ''}` : '',
  ].filter(Boolean).join('\n');

  const v = vue.getProperties().voiRange;
  if (v) {
    const { windowWidth: largeur, windowCenter: centre } = cs.utilities.windowLevel.toWindowLevel(v.lower, v.upper);
    $('bd').textContent = `Largeur ${nb(largeur)}\nCentre ${nb(centre)}\nZoom ${nb(vue.getZoom() * 100)} %`;
  }
  if (orientee(coupe)) {
    const d = directions(vue, sensRadio(coupe));
    ['oh', 'od', 'ob', 'og'].forEach((id, i) => { $(id).textContent = d[i]; });
  } else for (const i of ['oh', 'ob', 'og', 'od']) $(i).textContent = '';
  $('coupe').value = idx + 1;
  $('num').textContent = `${idx + 1} / ${ids.length}`;
}

/* ---------- Listes ---------- */
function listerSeries() {
  $('series').replaceChildren(...series.map((s) => {
    const b = document.createElement('button');
    b.className = 'serie';
    b.setAttribute('aria-pressed', s === serie);
    const d = document.createElement('small');
    d.textContent = `${s.modalite} · ${s.ids.length} image${s.ids.length > 1 ? 's' : ''}`;
    if (s.radio) d.textContent = [s.modalite, s.region, s.incidence, s.cote, s.ids.length > 1 && `${s.ids.length} images`].filter(Boolean).join(' · ');
    b.append(s.serie || (s.radio && s.etude) || `Série ${s.numSerie || '?'}`, d);
    b.onclick = () => s !== serie && afficher(s);
    return b;
  }));
}

let mesuresPrevues = false;
function planifierMesures() {
  if (mesuresPrevues) return;
  mesuresPrevues = true;
  setTimeout(() => { mesuresPrevues = false; listerMesures(); }, 150);
}
function valeur(a) {
  if (a.invalidated) return ''; // tracé modifié depuis le dernier calcul : l'ancienne valeur serait fausse
  const s = Object.values(a.data.cachedStats ?? {})[0];
  if (!s) return '';
  const u = (x) => (Array.isArray(x) ? x.join(' ') : x ?? '');
  if (s.length != null) return `${nb(s.length, 1)} ${u(s.unit)}`;
  if (s.angle != null) return `${nb(s.angle, 1)}°`;
  if (s.mean != null) return `Moy. ${nb(s.mean, 1)} ${u(s.modalityUnit)}, σ ${nb(s.stdDev, 1)}, ${nb(s.area, 1)} ${u(s.areaUnit)}`;
  if (s.value != null) return `${nb([s.value].flat()[0], 1)} ${u(s.modalityUnit)}`;
  return '';
}
// Plan de la mesure : coupe d'origine, ou plan reconstruit.
function situer(a) {
  const s = series.find((x) => x.ids.some((i) => i.imageId === a.metadata.referencedImageId)) ?? serieDe.get(a.annotationUID) ?? serie;
  serieDe.set(a.annotationUID, s);
  const i = s.ids.findIndex((x) => x.imageId === a.metadata.referencedImageId);
  if (i >= 0) return { s, i, lieu: `coupe ${i + 1}` };
  const n = (a.metadata.viewPlaneNormal ?? [0, 0, 0]).map(Math.abs);
  const k = n.indexOf(Math.max(...n));
  return { s, i, lieu: n[k] < 0.98 ? 'plan oblique' : ['sagittal', 'coronal', 'axial'][k] };
}
const mesures = () => cst.annotation.state.getAllAnnotations().filter((a) => NOMS_MESURES[a.metadata.toolName]);
const redessiner = () => { if (enVolume) vol.rendreVolume(); else if (serie) vue.render(); };

async function allerMesure(a, s, i) {
  const point = a.data.handles.points[0];
  if (enVolume && s === serie) return vol.centrerSur(point);
  if (i >= 0) return s === serie ? allerA(i) : afficher(s, i);
  if (s !== serie) await afficher(s);
  if (await entrerVolume()) vol.centrerSur(point);
}
function listerMesures() {
  const lignes = mesures().map((a) => {
    const { s, i, lieu } = situer(a);
    const div = document.createElement('div');
    div.className = 'mesure';
    const aller = document.createElement('button');
    const val = document.createElement('small');
    // Changer d'image juste après le tracé peut interrompre le calcul : il reprend quand la coupe se réaffiche.
    val.textContent = valeur(a) || 'Clique ici pour calculer';
    aller.append(`${NOMS_MESURES[a.metadata.toolName]}, ${lieu}`, val);
    aller.onclick = () => allerMesure(a, s, i);
    const suppr = document.createElement('button');
    suppr.textContent = '×';
    suppr.title = 'Supprimer cette mesure';
    suppr.setAttribute('aria-label', suppr.title);
    suppr.onclick = () => { cst.annotation.state.removeAnnotation(a.annotationUID); redessiner(); listerMesures(); };
    div.append(aller, suppr);
    return div;
  });
  if (!lignes.length) {
    const p = document.createElement('p');
    p.className = 'vide';
    p.textContent = 'Aucune mesure.';
    lignes.push(p);
    $('effacer').hidden = true;
  } else $('effacer').hidden = false;
  $('mesures').replaceChildren(...lignes);
}

/* ---------- Planche de clichés ---------- */
installerPlanche({
  message,
  identiteMasquee: () => $('masquer').checked,
  preparer() {
    arreter();
    return enVolume ? vol.masquerRepere() : () => {};
  },
  sources({ visibles }) {
    if (!serie) return [];
    const { coupe: c } = ids[idx];
    const examen = () => ({ patient: c.patient, patientId: c.patientId, date: jour(c.date), etude: c.etude, modalite: c.modalite });
    if (enVolume) {
      const tout = vol.sourcesVolume().map((s) => ({ ...s, examen, paires: s.paires?.map((x) => ({ ...x, examen })) }));
      const grand = tout.filter((s) => s.grand);
      if (visibles) return grand.length ? grand : tout.filter((s) => !s.paires);
      return tout;
    }
    return [{
      id: '2d', nom: serie.serie || 'Coupes de la série', vue, element: vueEl, moteur: cs.getRenderingEngine(MOTEUR), examen,
      oriente: orientee(c), sens: sensRadio(c), echelle: !!c.espacement && !c.radio, // une radio est agrandie : pas de règle 
      total: ids.length, position: () => idx, aller: allerA,
      legende: () => (c.radio ? `${serie.serie || c.region || c.modalite} · ` : '') + $('bg').textContent.split('\n').filter((t) => !t.endsWith('kV')).concat($('bd').textContent.split('\n').slice(0, 2)).join(' · ').replace(' / ', '/').replace('Position ', '').replace('Épaisseur', 'ép.').replace('Largeur', 'L').replace(' · Centre', ' C'),
    }];
  },
});

/* ---------- Commandes ---------- */
function inverser() {
  if (!serie) return;
  if (enVolume) return vol.inverserVolume();
  vue.setProperties({ invert: !vue.getProperties().invert });
  vue.render();
}
function reinitialiser() {
  if (!serie) return;
  if (enVolume) {
    $('projection').value = 'aucune';
    projeter();
    vol.reinitialiserVolume(fenetreExamen());
    $('preset').value = 'defaut';
    return;
  }
  vue.resetProperties();
  appliquerPreset($('preset').options[0].value);
  vue.resetCamera();
  vue.setViewPresentation({ rotation: 0, flipHorizontal: false, flipVertical: false });
  vue.render();
  infos();
}
function presentation(change) {
  if (!serie || enVolume) return;
  vue.setViewPresentation(change(vue.getViewPresentation()));
  vue.render();
  infos();
}
$('ouvrir').onclick = () => $('dossier').click();
$('dossier').onchange = (e) => { const f = [...e.target.files]; e.target.value = ''; ouvrir(f); };
$('preset').onchange = (e) => appliquerPreset(e.target.value);
$('inverser').onclick = inverser;
$('tourner').onclick = () => presentation((p) => ({ rotation: ((p.rotation ?? 0) + 90) % 360 }));
$('miroir').onclick = () => presentation((p) => ({ flipHorizontal: !p.flipHorizontal }));
$('reset').onclick = reinitialiser;
$('masquer').onchange = infos;
$('coupe').oninput = (e) => { arreter(); allerA(+e.target.value - 1); };
$('lecture').onclick = lecture;
$('reconstruire').onclick = () => (enVolume ? quitterVolume() : entrerVolume());
$('projection').onchange = projeter;
$('epaisseur').oninput = projeter;
$('rendu').onchange = changerRendu;
$('segmenter').onclick = segmenter;
$('tousOrganes').onclick = () => voirOrganes(serie.seg.organes, true);
$('aucunOrgane').onclick = () => voirOrganes(serie.seg.organes, false);
$('exporter').onclick = exporterOrganes;
sgm.disponible().then((oui) => { segDisponible = oui; $('blocSeg').hidden = !oui || enCotes; });
$('comparer').onclick = comparer;
for (const id of ['cotePlan', 'coteChamp', 'coteLie']) $(id).onchange = () => vol.reglerCotes(reglagesCotes());
$('effacer').onclick = () => { for (const a of [...mesures()]) cst.annotation.state.removeAnnotation(a.annotationUID); redessiner(); listerMesures(); };

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || $('planche').open || e.target.matches('select, input')) return;
  const o = OUTILS.find((x) => x[2] === e.key.toUpperCase());
  const pas = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1, PageUp: -10, PageDown: 10 }[e.key];
  if (o) choisirOutil(o[1].toolName);
  else if (enVolume && !enCotes && e.key.toLowerCase() === 'c') choisirOutil(REPERE);
  else if (enCotes && pas) vol.defilerCotes(pas);
  else if (enVolume && (pas || [' ', 'Home', 'End'].includes(e.key))) return;
  else if (pas) allerA(idx + pas);
  else if (e.key === 'Home') allerA(0);
  else if (e.key === 'End') allerA(ids.length - 1);
  else if (e.key === ' ') lecture();
  else if (e.key.toLowerCase() === 'i') inverser();
  else if (e.key.toLowerCase() === 'r') reinitialiser();
  else return;
  e.preventDefault();
});

/* ---------- Glisser-déposer ---------- */
async function parcourir(entree) {
  if (entree.isFile) return [await new Promise((ok, ko) => entree.file(ok, ko))];
  const lecteur = entree.createReader();
  const tout = [];
  for (;;) { // readEntries rend au plus 100 éléments à la fois
    const lot = await new Promise((ok, ko) => lecteur.readEntries(ok, ko));
    if (!lot.length) break;
    for (const e of lot) tout.push(...await parcourir(e));
  }
  return tout;
}
addEventListener('dragover', (e) => { e.preventDefault(); $('scene').classList.add('survol'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('scene').classList.remove('survol'); });
addEventListener('drop', async (e) => {
  e.preventDefault();
  $('scene').classList.remove('survol');
  const entrees = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry()).filter(Boolean);
  try {
    ouvrir((await Promise.all(entrees.map(parcourir))).flat());
  } catch (err) {
    console.error(err);
    message("Ce dossier n'a pas pu être lu. Essaie le bouton Ouvrir un dossier.", 5000);
  }
});

$('ouvrir').disabled = true;
demarrer().then(() => { $('ouvrir').disabled = false; }, (e) => {
  console.error(e);
  message(`Le visualiseur n'a pas pu démarrer : ${e.message}`);
});
