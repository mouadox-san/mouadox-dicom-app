// Outils et mises en forme communs à la vue 2D et aux reconstructions.
import * as cst from '@cornerstonejs/tools';

const { MouseBindings } = cst.Enums;
export const REPERE = cst.CrosshairsTool.toolName;

export const PRESETS = {
  Parenchyme: [1500, -550],
  Médiastin: [400, 40],
  Abdomen: [350, 50],
  Foie: [150, 60],
  Cerveau: [80, 40],
  Os: [2200, 500],
  Rochers: [4000, 700],
};
export const OUTILS = [
  ['Contraste', cst.WindowLevelTool, 'W'],
  ['Déplacer', cst.PanTool, 'P'],
  ['Zoom', cst.ZoomTool, 'Z'],
  ['Distance', cst.LengthTool, 'D'],
  ['Angle', cst.AngleTool, 'A'],
  ['Ellipse', cst.EllipticalROITool, 'E'],
  ['Rectangle', cst.RectangleROITool, 'T'],
  ['Densité', cst.ProbeTool, 'H'],
];
export const NOMS_MESURES = Object.fromEntries(OUTILS.slice(3).map(([nom, T]) => [T.toolName, nom]));

export const nb = (v, n = 0) => v.toLocaleString('fr-FR', { maximumFractionDigits: n });

// Lettres anatomiques d'une direction dans le repère patient (LPS).
export function lettres(v) {
  return [['G', 'D'], ['P', 'A'], ['S', 'I']]
    .map(([plus, moins], i) => ({ l: v[i] > 0 ? plus : moins, a: Math.abs(v[i]) }))
    .filter((x) => x.a > 0.3).sort((x, y) => y.a - x.a).map((x) => x.l).join('');
}
// Lettres d'une radiographie : le fichier donne le sens des lignes et des colonnes (ex. L et F).
const FR = { L: 'G', R: 'D', A: 'A', P: 'P', H: 'S', F: 'I' };
const OPPOSE = { L: 'R', R: 'L', A: 'P', P: 'A', H: 'F', F: 'H' };
const lettresRadio = ([ligne, colonne]) => (v) => {
  const [code, signe] = Math.abs(v[0]) > Math.abs(v[1]) ? [ligne, v[0]] : [colonne, v[1]];
  return [...code].map((c) => FR[signe > 0 ? c : OPPOSE[c]] ?? '').join('');
};
// Directions haut, droite, bas, gauche de l'image affichée.
export function directions(vue, sens) {
  const { viewUp: h, viewPlaneNormal: n } = vue.getCamera();
  const d = [h[1] * n[2] - h[2] * n[1], h[2] * n[0] - h[0] * n[2], h[0] * n[1] - h[1] * n[0]];
  const inv = (x) => x.map((y) => -y);
  return [h, d, inv(h), inv(d)].map(sens?.length === 2 ? lettresRadio(sens) : lettres);
}

function texteSurface(data, cible) {
  const s = data.cachedStats?.[cible];
  if (s?.mean == null) return [];
  const u = s.modalityUnit ?? '';
  return [`Surface ${nb(s.area, 1)} ${s.areaUnit}`, `Moyenne ${nb(s.mean, 1)} ${u}`, `Min ${nb(s.min)} / Max ${nb(s.max)} ${u}`, `Écart-type ${nb(s.stdDev, 1)}`];
}

export function creerGroupe(id) {
  const g = cst.ToolGroupManager.createToolGroup(id);
  for (const [, T] of OUTILS) {
    const surface = T === cst.EllipticalROITool || T === cst.RectangleROITool;
    g.addTool(T.toolName, surface ? { getTextLines: texteSurface } : {});
  }
  g.addTool(cst.StackScrollTool.toolName);
  g.setToolActive(cst.StackScrollTool.toolName, { bindings: [{ mouseButton: MouseBindings.Wheel }] });
  for (const nom of Object.keys(NOMS_MESURES)) g.setToolPassive(nom);
  return g;
}

// Bouton gauche : outil choisi. Droit : zoom. Molette enfoncée : déplacement.
export function activer(g, nom, ancien) {
  const boutons = {
    [cst.PanTool.toolName]: [{ mouseButton: MouseBindings.Auxiliary }],
    [cst.ZoomTool.toolName]: [{ mouseButton: MouseBindings.Secondary }],
  };
  (boutons[nom] ??= []).push({ mouseButton: MouseBindings.Primary });
  if (ancien && ancien !== nom && g.hasTool(ancien)) {
    if (NOMS_MESURES[ancien]) g.setToolPassive(ancien, { removeAllBindings: true });
    else if (ancien === REPERE) g.setToolEnabled(ancien); // les lignes restent visibles
    else g.setToolDisabled(ancien);
  }
  for (const [t, bindings] of Object.entries(boutons)) {
    if (t !== REPERE) g.setToolDisabled(t);
    g.setToolActive(t, { bindings });
  }
}
