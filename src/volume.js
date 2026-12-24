// Reconstructions : trois plans avec repère croisé, projections (MIP…) et rendu 3D.
import * as cs from '@cornerstonejs/core';
import * as cst from '@cornerstonejs/tools';
import { appliquerRendu } from './rendu3d.js';
import { REPERE, activer, creerGroupe, directions, nb } from './outils.js';

const MOTEUR = 'moteur-volume';
const GROUPE = 'groupe-plans';
const GROUPE_3D = 'groupe-3d';
const { MouseBindings } = cst.Enums;
const { BlendModes, OrientationAxis, ViewportType, Events } = cs.Enums;

export const PLANS = {
  axial: { nom: 'Axial', axe: OrientationAxis.AXIAL, couleur: '#ff6b6b' },
  sagittal: { nom: 'Sagittal', axe: OrientationAxis.SAGITTAL, couleur: '#f2d04b' },
  coronal: { nom: 'Coronal', axe: OrientationAxis.CORONAL, couleur: '#4fd18b' },
};
// Comparaison droite / gauche : la vue de gauche montre le côté droit du patient.
const COTES = { coteD: { signe: -1 }, coteG: { signe: 1 } };
const TOUS = [...Object.keys(PLANS), ...Object.keys(COTES)];
const PROJECTIONS = {
  aucune: BlendModes.COMPOSITE,
  mip: BlendModes.MAXIMUM_INTENSITY_BLEND,
  minip: BlendModes.MINIMUM_INTENSITY_BLEND,
  moyenne: BlendModes.AVERAGE_INTENSITY_BLEND,
};

let moteur = null;
let groupe = null;
let groupeCotes = null;
let outilCotes = null;
let cotes = null; // comparaison affichée : { plan, milieu, lie, cams }
let gel = false; // vrai pendant la synchronisation d'un côté sur l'autre
let outilActif = null;
let voi = null;
let numero = 0;
let ouvert = false;
let contexte3D = [];
let affiche = null; // volume actuellement chargé dans les vues
let surVoi = () => {};
const cellules = {};

const vue = (id) => moteur.getViewport(id);
export const plans = () => TOUS.map(vue);
export const vue3D = () => vue('3d');

// Une reconstruction n'est juste que si les coupes sont parallèles et régulières.
export function empechement(s) {
  if (s.coupes.some((c) => c.images > 1)) return 'Les fichiers qui contiennent plusieurs images ne sont pas pris en charge en 3D.';
  if (s.coupes.length < 5) return 'Il faut au moins 5 coupes pour une reconstruction.';
  if (s.coupes.some((c) => c.profondeur == null)) return "Cette série n'indique pas la position des coupes.";
  const ecarts = s.coupes.slice(1).map((c, i) => c.profondeur - s.coupes[i].profondeur);
  const median = [...ecarts].sort((a, b) => a - b)[ecarts.length >> 1];
  if (median <= 0) return 'Plusieurs coupes ont la même position.';
  if (ecarts.some((e) => Math.abs(e - median) > Math.max(0.05, median * 0.05))) {
    return "L'espacement des coupes est irrégulier, il en manque peut-être. Les mesures seraient fausses.";
  }
  const [o] = s.coupes;
  const derniere = s.coupes.at(-1);
  // Statif incliné : les coupes glissent latéralement au lieu de s'empiler.
  const trajet = Math.hypot(...derniere.position.map((v, i) => v - o.position[i]));
  if (trajet - (derniere.profondeur - o.profondeur) > 0.5) return 'Acquisition à statif incliné : non prise en charge en 3D.';
  return null;
}

function legende(id) {
  const c = cellules[id];
  if (!c || !ouvert) return;
  const v = vue(id);
  const d = directions(v);
  c.reperes.forEach((el, i) => { el.textContent = d[i]; });
  if (id === '3d') return;
  if (COTES[id]) {
    if (!cotes) return;
    c.nom.textContent = nomCote(id);
  }
  const e = v.getSlabThickness();
  const w = voi && cs.utilities.windowLevel.toWindowLevel(voi.lower, voi.upper);
  c.texte.textContent = [
    `Coupe ${v.getSliceIndex() + 1} / ${v.getNumberOfSlices()}`,
    e > 0.5 ? `Projection ${nb(e)} mm` : '',
    w ? `L ${nb(w.windowWidth)} / C ${nb(w.windowCenter)}` : '',
  ].filter(Boolean).join('\n');
}

function construire(conteneur) {
  const cadreCotes = document.createElement('div');
  cadreCotes.className = 'cotes';
  const blocs = [...Object.entries(PLANS), ['3d', { nom: '3D', couleur: '#e4e8ea' }], ...Object.keys(COTES).map((id) => [id, { nom: '', couleur: '#e0a83a' }])].map(([id, p]) => {
    const cel = document.createElement('div');
    cel.className = 'cellule';
    const zone = document.createElement('div');
    zone.className = 'zone';
    zone.addEventListener('contextmenu', (e) => e.preventDefault());
    const nom = document.createElement('b');
    nom.className = 'nom';
    nom.textContent = p.nom;
    nom.style.color = p.couleur;
    const texte = document.createElement('div');
    texte.className = 'coin bg';
    const reperes = ['haut', 'droite', 'bas', 'gauche'].map((k) => {
      const b = document.createElement('b');
      b.className = `orient ${k}`;
      return b;
    });
    const plein = document.createElement('button');
    plein.className = 'plein';
    plein.textContent = 'Agrandir';
    plein.onclick = () => {
      const grand = cel.classList.toggle('grand');
      plein.textContent = grand ? 'Réduire' : 'Agrandir';
      conteneur.classList.toggle('agrandi', grand);
    };
    if (COTES[id]) plein.hidden = true;
    cel.append(zone, nom, texte, ...reperes, plein);
    cellules[id] = { cel, zone, texte, reperes, nom };
    return cel;
  });
  cadreCotes.append(...blocs.splice(4));
  conteneur.replaceChildren(...blocs, cadreCotes);
}

// Le moteur est créé une seule fois puis réutilisé : le recréer mélange les contextes WebGL.
function installer(conteneur) {
  construire(conteneur);
  moteur = new cs.RenderingEngine(MOTEUR);
  moteur.setViewports([
    ...TOUS.map((id) => ({
      viewportId: id, type: ViewportType.ORTHOGRAPHIC, element: cellules[id].zone, defaultOptions: { orientation: (PLANS[id] ?? PLANS.axial).axe },
    })),
    { viewportId: '3d', type: ViewportType.VOLUME_3D, element: cellules['3d'].zone, defaultOptions: { orientation: OrientationAxis.CORONAL, background: [0, 0, 0] } },
  ]);
  groupe = creerGroupe(GROUPE);
  groupe.addTool(REPERE, {
    getReferenceLineColor: (id) => PLANS[id]?.couleur,
    getReferenceLineControllable: () => true,
    getReferenceLineDraggableRotatable: () => true,
    getReferenceLineSlabThicknessControlsOn: () => false,
  });
  for (const id of Object.keys(PLANS)) groupe.addViewport(id, MOTEUR);
  groupeCotes = creerGroupe('groupe-cotes');
  for (const id of Object.keys(COTES)) groupeCotes.addViewport(id, MOTEUR);
  const g3 = cst.ToolGroupManager.createToolGroup(GROUPE_3D);
  for (const [T, ...b] of [[cst.TrackballRotateTool, MouseBindings.Primary], [cst.ZoomTool, MouseBindings.Secondary, MouseBindings.Wheel], [cst.PanTool, MouseBindings.Auxiliary]]) {
    g3.addTool(T.toolName);
    g3.setToolActive(T.toolName, { bindings: b.map((mouseButton) => ({ mouseButton })) });
  }
  g3.addViewport('3d', MOTEUR);

  for (const id of [...TOUS, '3d']) {
    const { zone } = cellules[id];
    zone.addEventListener(Events.CAMERA_MODIFIED, () => {
      if (!ouvert) return;
      if (COTES[id]) suivre(id);
      legende(id);
    });
    if (id !== '3d') zone.addEventListener(Events.VOI_MODIFIED, (e) => ouvert && reglerVoi(e.detail.range, id));
  }
  const observateur = new ResizeObserver(() => ouvert && ajuster());
  for (const { zone } of Object.values(cellules)) observateur.observe(zone);
}
function ajuster() {
  moteur.resize(true, true);
  Object.keys(cellules).forEach(legende);
}

export async function ouvrirVolume({ conteneur, serie, voiRange, fenetre, invert, rendu, changementVoi, valide }) {
  surVoi = changementVoi;
  serie.volumeId ??= `cornerstoneStreamingImageVolume:serie-${++numero}`;
  const volume = await cs.volumeLoader.createAndCacheVolume(serie.volumeId, { imageIds: serie.ids.map((i) => i.imageId) });
  if (!valide()) return false;
  volume.load();
  if (!moteur) installer(conteneur);
  if (affiche !== serie.volumeId) {
    await cs.setVolumesForViewports(moteur, [{ volumeId: serie.volumeId }], [...TOUS, '3d']);
    affiche = serie.volumeId;
    if (!valide()) return false;
  }
  quitterCotes();
  voi = { ...voiRange };
  moteur.resize(true, false);
  for (const v of plans()) v.setProperties({ voiRange: voi });
  contexte3D = [serie.modalite, fenetre];
  appliquerRendu(vue('3d'), rendu, ...contexte3D);
  projeter('aucune');
  choisirOutilVolume(REPERE);
  reinitialiserVolume(voi, invert);
  ouvert = true;
  Object.keys(cellules).forEach(legende);
  return true;
}

export function fermerVolume() {
  if (!moteur) return;
  for (const { zone } of Object.values(cellules)) cst.cancelActiveManipulations(zone);
  ouvert = false;
  quitterCotes();
}

// À appeler avant de vider le cache : libère l'examen précédent.
export function oublierVolume() {
  fermerVolume();
  affiche = null;
  if (moteur) for (const v of moteur.getViewports()) v.removeAllActors();
}

export function choisirOutilVolume(nom) {
  for (const id of TOUS) cst.cancelActiveManipulations(cellules[id].zone);
  if (cotes) {
    activer(groupeCotes, nom, outilCotes);
    outilCotes = nom;
    return;
  }
  activer(groupe, nom, outilActif);
  outilActif = nom;
}

// Garde la même fenêtre dans les trois plans.
export function reglerVoi(range, source) {
  if (!ouvert || !range) return;
  const pareil = (a) => a && Math.abs(a.lower - range.lower) < 0.01 && Math.abs(a.upper - range.upper) < 0.01;
  if (source && pareil(voi)) return;
  voi = { ...range };
  for (const v of plans()) if (!pareil(v.getProperties().voiRange)) { v.setProperties({ voiRange: voi }); v.render(); }
  TOUS.forEach(legende);
  surVoi(voi);
}

// Vues utilisables pour la planche de clichés.
export function sourcesVolume() {
  if (cotes) return sourcesCotes();
  return Object.entries(cellules).filter(([id]) => !COTES[id]).map(([id, c]) => {
    const v = vue(id);
    const plan = PLANS[id];
    const base = { id, nom: plan?.nom ?? '3D', vue: v, moteur, element: c.zone, cellule: c.cel, grand: c.cel.classList.contains('grand'), oriente: true, echelle: !!plan };
    if (!plan) return { ...base, legende: () => '3D' };
    return {
      ...base,
      total: v.getNumberOfSlices(),
      position: () => v.getSliceIndex(),
      aller: (i) => cs.utilities.jumpToSlice(c.zone, { imageIndex: i }),
      legende: () => `${plan.nom} · ${c.texte.textContent.replaceAll('\n', ' · ').replaceAll(' / ', '/').replace('/C', ' C')}`,
    };
  });
}
// Retire le repère croisé pendant les captures ; la fonction rendue le remet.
export function masquerRepere() {
  if (cotes || outilActif !== REPERE) return () => {};
  choisirOutilVolume(cst.PanTool.toolName);
  groupe.setToolDisabled(REPERE);
  return () => choisirOutilVolume(REPERE);
}

export function projeter(mode, epaisseur) {
  for (const v of plans()) {
    v.setBlendMode(PROJECTIONS[mode]);
    if (mode === 'aucune') v.resetSlabThickness();
    else v.setSlabThickness(epaisseur);
    v.render();
  }
  TOUS.forEach(legende);
}

/* ---------- Comparaison droite / gauche ---------- */
// Milieu du corps (x) près de la hauteur z, d'après les voxels plus denses que l'air.
function milieuCorps(z) {
  const volume = cs.cache.getVolume(affiche);
  const donnees = volume.voxelManager.getCompleteScalarDataArray();
  const [nx, ny, nz] = volume.dimensions;
  const [o, s, d] = [volume.origin, volume.spacing, volume.direction];
  const [modalite, f] = contexte3D;
  const seuil = modalite === 'CT' ? -200 : f.lower + 0.15 * (f.upper - f.lower);
  let somme = 0;
  let n = 0;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j += 4) for (let i = 0; i < nx; i += 4) {
    if (donnees[(k * ny + j) * nx + i] < seuil) continue;
    const [a, b, c] = [i * s[0], j * s[1], k * s[2]];
    if (Math.abs(o[2] + a * d[2] + b * d[5] + c * d[8] - z) > 30) continue;
    somme += o[0] + a * d[0] + b * d[3] + c * d[6];
    n++;
  }
  return n ? somme / n : vue('axial').getCamera().focalPoint[0];
}
// Le nom suit la position réelle : il reste juste même si on déplace une vue de l'autre côté.
function nomCote(id) {
  const ecart = vue(id).getCamera().focalPoint[0] - cotes.milieu;
  return Math.abs(ecart) < 5 ? 'Milieu' : ecart < 0 ? 'Côté droit' : 'Côté gauche';
}
function centresCotes() {
  const c = groupe.getToolInstance(REPERE).toolCenter;
  const ecart = Math.abs(c[0] - cotes.milieu);
  const e = ecart > 15 ? ecart : 45; // repère posé près du milieu : écart habituel des rochers
  return Object.fromEntries(Object.entries(COTES).map(([id, { signe }]) => [id, [cotes.milieu + signe * e, c[1], c[2]]]));
}
const noter = (id) => {
  const { focalPoint: f, parallelScale: s } = vue(id).getCamera();
  cotes.cams[id] = { f: [...f], s };
};
function placerCotes(centres) {
  gel = true;
  for (const id of Object.keys(COTES)) {
    const v = vue(id);
    v.setOrientation(PLANS[cotes.plan].axe);
    v.resetCamera();
    const { focalPoint: f, position: p } = v.getCamera();
    const { clientWidth: l, clientHeight: h } = cellules[id].zone;
    v.setCamera({ focalPoint: centres[id], position: p.map((x, i) => x + centres[id][i] - f[i]), parallelScale: (cotes.champ / 2) * Math.max(1, h / l) });
    v.render();
    noter(id);
  }
  gel = false;
  Object.keys(COTES).forEach(legende);
}
// Reporte sur l'autre côté le même mouvement, en miroir par rapport au milieu du corps.
function suivre(id) {
  if (!cotes || gel) return;
  const avant = cotes.cams[id];
  noter(id);
  const m = cotes.cams[id].f.map((x, i) => (x - avant.f[i]) * (i ? 1 : -1));
  const zoom = cotes.cams[id].s / avant.s;
  if (!cotes.lie || (Math.hypot(...m) < 1e-4 && Math.abs(zoom - 1) < 1e-6)) return;
  const autre = id === 'coteD' ? 'coteG' : 'coteD';
  const v = vue(autre);
  const c = v.getCamera();
  gel = true;
  v.setCamera({ focalPoint: c.focalPoint.map((x, i) => x + m[i]), position: c.position.map((x, i) => x + m[i]), parallelScale: c.parallelScale * zoom });
  v.render();
  noter(autre);
  gel = false;
  legende(autre);
}
export function comparerCotes({ plan, champ, lie }) {
  const c = groupe.getToolInstance(REPERE).toolCenter;
  cotes = { plan, champ, lie, milieu: milieuCorps(c[2]), cams: {} };
  cellules.coteD.cel.parentElement.classList.add('visible');
  moteur.resize(true, true);
  placerCotes(centresCotes());
  choisirOutilVolume(cst.WindowLevelTool.toolName);
}
export function reglerCotes({ plan, champ, lie }) {
  if (!cotes) return;
  cotes.lie = lie;
  if (plan === cotes.plan && champ === cotes.champ) return;
  Object.assign(cotes, { plan, champ });
  placerCotes(Object.fromEntries(Object.keys(COTES).map((id) => [id, [...cotes.cams[id].f]])));
}
export function quitterCotes() {
  if (!cotes) return;
  for (const id of Object.keys(COTES)) cst.cancelActiveManipulations(cellules[id].zone);
  cotes = null;
  cellules.coteD.cel.parentElement.classList.remove('visible');
}
export const defilerCotes = (pas) => cotes && cs.utilities.scroll(vue('coteD'), { delta: pas });
function sourcesCotes() {
  const l = Object.keys(COTES).map((id) => {
    const v = vue(id);
    const c = cellules[id];
    return {
      id, nom: nomCote(id), titre: () => nomCote(id), carre: true, vue: v, moteur, element: c.zone, cellule: c.cel, oriente: true, echelle: true,
      total: v.getNumberOfSlices(), position: () => v.getSliceIndex(),
      aller: (i) => cs.utilities.jumpToSlice(c.zone, { imageIndex: i }),
      legende: () => `${nomCote(id)} · ${PLANS[cotes.plan].nom} · ${c.texte.textContent.replaceAll('\n', ' · ').replaceAll(' / ', '/').replace('/C', ' C')}`,
    };
  });
  // Les paires suivent le côté droit : l'autre vue se déplace avec lui.
  const lier = (oui) => { const avant = cotes.lie; cotes.lie = oui; return avant; };
  const paires = { ...l[0], id: 'paires', nom: 'Droite et gauche, par paires', paires: l, lier };
  return [paires, ...l];
}

export function rendu3D(preset) {
  const v = vue('3d');
  appliquerRendu(v, preset, ...contexte3D);
  v.render();
}

export function inverserVolume() {
  for (const v of plans()) { v.setProperties({ invert: !v.getProperties().invert }); v.render(); }
}

export function reinitialiserVolume(range, invert = false) {
  for (const id of Object.keys(COTES)) vue(id).setProperties({ invert });
  if (cotes) { // garde les 3 plans et le repère en place
    placerCotes(centresCotes());
    reglerVoi(range);
    moteur.render();
    return;
  }
  for (const [id, p] of Object.entries(PLANS)) {
    const v = vue(id);
    v.setProperties({ invert });
    v.setOrientation(p.axe);
    v.resetCamera();
  }
  groupe.getToolInstance(REPERE).computeToolCenter();
  const v3 = vue('3d');
  v3.setOrientation(OrientationAxis.CORONAL);
  v3.resetCamera();
  reglerVoi(range);
  moteur.render();
}

export function centrerSur(point) {
  if (cotes) {
    const id = point[0] < cotes.milieu ? 'coteD' : 'coteG';
    const v = vue(id);
    const { focalPoint: f, position: p } = v.getCamera();
    v.setCamera({ focalPoint: [...point], position: p.map((x, i) => x + point[i] - f[i]) });
    moteur.render();
    return;
  }
  groupe.getToolInstance(REPERE).setToolCenter([...point]);
  moteur.render();
}
export const rendreVolume = () => { if (ouvert) moteur.render(); };
