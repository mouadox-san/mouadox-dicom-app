// Segmentation des organes : échange avec le serveur local, affichage en coupe et en 3D.
import * as cs from '@cornerstonejs/core';
import * as cst from '@cornerstonejs/tools';
import vtkActor from '@kitware/vtk.js/Rendering/Core/Actor.js';
import vtkMapper from '@kitware/vtk.js/Rendering/Core/Mapper.js';
import vtkPolyData from '@kitware/vtk.js/Common/DataModel/PolyData.js';
import vtkPolyDataNormals from '@kitware/vtk.js/Filters/Core/PolyDataNormals.js';
import { couleurDe, groupeDe, nomFrancais } from './organes-noms.js';

const LABELMAP = cst.Enums.SegmentationRepresentations.Labelmap;
let numero = 0;
let encours = null; // identifiant de la segmentation en cours sur le serveur

const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function appel(chemin, options) {
  let r;
  try { r = await fetch(`/api/${chemin}`, options); } catch { throw new Error('le serveur local ne répond pas, relance Visualiseur.bat'); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erreur ?? `erreur ${r.status}`);
  return r;
}
export const disponible = async () => {
  try { return (await (await appel('disponible')).json()).disponible; } catch { return false; }
};
export function annuler() {
  if (encours) fetch(`/api/annuler/${encours}`, { method: 'POST' }).catch(() => {});
  encours = null;
}

// Envoie les voxels et la géométrie, sans aucune donnée du patient.
export async function segmenter(serie, rapide, progression, valide) {
  const v = cs.cache.getVolume(serie.volumeId);
  const donnees = v.voxelManager.getCompleteScalarDataArray();
  const types = { Int16Array: '<i2', Uint16Array: '<u2', Float32Array: '<f4' };
  const type = types[donnees.constructor.name];
  const envoi = type ? donnees : Float32Array.from(donnees);
  const meta = {
    type: type ?? '<f4', dimensions: [...v.dimensions], spacing: [...v.spacing], origin: [...v.origin], direction: [...v.direction],
    modalite: serie.modalite, rapide,
  };
  progression('Envoi du volume au programme local…');
  const { id } = await (await appel('segmenter', { method: 'POST', headers: { 'X-Volume': encodeURIComponent(JSON.stringify(meta)) }, body: new Blob([envoi]) })).json();
  encours = id;
  const debut = performance.now();
  for (;;) {
    if (!valide() || encours !== id) { if (encours === id) annuler(); return null; }
    const e = await (await appel(`etat/${id}`)).json();
    if (e.erreur) { annuler(); throw new Error(e.erreur); }
    if (e.pret) break;
    progression(`${e.texte || 'Démarrage…'} ${Math.round((performance.now() - debut) / 1000)} s`);
    await attendre(1000);
  }
  progression('Chargement du résultat…');
  const [infos, etiquettes, surfaces] = await Promise.all([
    appel(`organes/${id}`).then((r) => r.json()),
    appel(`etiquettes/${id}`).then((r) => r.arrayBuffer()),
    appel(`surfaces/${id}`).then((r) => r.arrayBuffer()),
  ]);
  if (encours === id) annuler(); // efface les fichiers temporaires
  if (!valide()) return null;
  const organes = infos.organes.map((o) => ({ ...o, titre: nomFrancais(o.nom), groupe: groupeDe(o.nom), couleur: couleurDe(o.nom, o.n), visible: true }));
  return { segId: `organes-${++numero}`, rapide, organes, etiquettes: new Uint8Array(etiquettes), surfaces, index: infos.surfaces, acteurs: null, en3d: false };
}

function creerActeurs(seg) {
  seg.acteurs = new Map();
  for (const { n, debut, sommets, triangles } of seg.index) {
    const o = seg.organes.find((x) => x.n === n);
    if (!o) continue;
    const t = new Uint32Array(seg.surfaces, debut + sommets * 12, triangles * 3);
    const cellules = new Uint32Array(triangles * 4);
    for (let i = 0; i < triangles; i++) {
      cellules[i * 4] = 3;
      cellules.set(t.subarray(i * 3, i * 3 + 3), i * 4 + 1);
    }
    const poly = vtkPolyData.newInstance();
    poly.getPoints().setData(new Float32Array(seg.surfaces, debut, sommets * 3), 3);
    poly.getPolys().setData(cellules);
    const normales = vtkPolyDataNormals.newInstance();
    normales.setInputData(poly);
    const mapper = vtkMapper.newInstance();
    mapper.setInputConnection(normales.getOutputPort());
    const actor = vtkActor.newInstance();
    actor.setMapper(mapper);
    const p = actor.getProperty();
    p.setColor(...o.couleur.map((c) => c / 255));
    p.setAmbient(0.2);
    p.setDiffuse(0.85);
    p.setSpecular(0.15);
    p.setSpecularPower(15);
    actor.setVisibility(o.visible && seg.en3d);
    seg.acteurs.set(n, actor);
  }
}

// Superpose les organes aux trois plans et ajoute leurs surfaces à la vue 3D.
export function montrer(seg, serie, plans, vue3d) {
  const { segmentation } = cst;
  if (!segmentation.state.getSegmentation(seg.segId)) {
    const lab = cs.volumeLoader.createAndCacheDerivedLabelmapVolume(serie.volumeId, { volumeId: `${seg.segId}-volume` });
    lab.voxelManager.setCompleteScalarDataArray(seg.etiquettes);
    segmentation.addSegmentations([{ segmentationId: seg.segId, representation: { type: LABELMAP, data: { volumeId: lab.volumeId } } }]);
  }
  const lut = Array.from({ length: 256 }, () => [0, 0, 0, 0]);
  for (const o of seg.organes) lut[o.n] = [...o.couleur, 255];
  for (const v of plans) {
    segmentation.addLabelmapRepresentationToViewport(v.id, [{ segmentationId: seg.segId, config: { colorLUTOrIndex: lut } }]);
  }
  segmentation.config.style.setStyle({ type: LABELMAP }, { renderFill: true, fillAlpha: 0.35, renderOutline: true, outlineWidth: 1.5 });
  if (!seg.acteurs) creerActeurs(seg);
  vue3d.addActors([...seg.acteurs].map(([n, actor]) => ({ uid: `${seg.segId}-${n}`, actor })), { resetCamera: false });
  for (const o of seg.organes) if (!o.visible) rendreVisible(seg, [o], false, plans);
}
export function rendreVisible(seg, organes, visible, plans) {
  for (const o of organes) {
    o.visible = visible;
    seg.acteurs?.get(o.n)?.setVisibility(visible && seg.en3d);
    for (const v of plans) cst.segmentation.config.visibility.setSegmentIndexVisibility(v.id, { segmentationId: seg.segId, type: LABELMAP }, o.n, visible);
  }
}
// Les surfaces ne sont visibles qu'avec le rendu « Organes ».
export function activer3D(seg, oui) {
  seg.en3d = oui;
  for (const o of seg.organes) seg.acteurs?.get(o.n)?.setVisibility(oui && o.visible);
}
export function retirer(seg, plans, vue3d) {
  for (const v of plans) cst.segmentation.removeLabelmapRepresentation(v.id, seg.segId);
  if (seg.acteurs) vue3d.removeActors([...seg.acteurs.keys()].map((n) => `${seg.segId}-${n}`));
}
export function oublier(seg) {
  if (cst.segmentation.state.getSegmentation(seg.segId)) cst.segmentation.removeSegmentation(seg.segId);
  if (seg.acteurs) for (const a of seg.acteurs.values()) a.delete();
  seg.acteurs = null;
}

export function csv(seg, unite) {
  const nombre = (x) => String(x).replace('.', ',');
  const lignes = [['Groupe', 'Structure', 'Volume (mL)', `Intensité moyenne${unite ? ` (${unite})` : ''}`, 'Coupé par le bord'],
    ...seg.organes.map((o) => [o.groupe, o.titre, nombre(o.ml), nombre(o.moyenne), o.partiel ? 'oui' : 'non'])];
  return `\ufeff${lignes.map((l) => l.join(';')).join('\r\n')}\r\n`;
}
