// Réglages du rendu 3D, exprimés directement en HU pour le scanner.
import vtkColorTransferFunction from '@kitware/vtk.js/Rendering/Core/ColorTransferFunction.js';
import vtkPiecewiseFunction from '@kitware/vtk.js/Common/DataModel/PiecewiseFunction.js';
import { Enums } from '@cornerstonejs/core';

const ivoire = [[200, 0.75, 0.45, 0.32], [450, 0.93, 0.82, 0.66], [1500, 1, 0.98, 0.93]];
const CT = {
  // Seuil haut : le bruit des tissus mous dépasse souvent 200 HU.
  os: { nom: 'Os', opacite: [[230, 0], [450, 0.45], [1500, 0.9]], couleur: ivoire },
  osPeau: {
    nom: 'Os et peau transparente',
    opacite: [[-600, 0], [-350, 0.07], [-150, 0], [230, 0], [450, 0.45], [1500, 0.9]],
    couleur: [[-600, 0.55, 0.7, 0.85], [-150, 0.55, 0.7, 0.85], ...ivoire],
  },
  peau: { nom: 'Peau', opacite: [[-500, 0], [-250, 0.8], [3000, 0.9]], couleur: [[-500, 0.75, 0.52, 0.42], [200, 0.93, 0.74, 0.62], [3000, 1, 0.95, 0.9]] },
  vaisseaux: { nom: 'Vaisseaux et os (injecté)', opacite: [[160, 0], [260, 0.3], [600, 0.6], [1500, 0.9]], couleur: [[160, 0.6, 0.08, 0.08], [350, 0.85, 0.2, 0.15], [600, 0.95, 0.85, 0.7], [1500, 1, 1, 0.95]] },
  mip: { nom: 'MIP', mip: true, opacite: [[-100, 0], [100, 0.4], [1200, 1]], couleur: [[-100, 0, 0, 0], [1200, 1, 1, 1]] },
};
// L'IRM n'a pas d'échelle fixe : valeurs relatives (0 à 1) à la fenêtre de l'examen.
const MR = {
  surface: { nom: 'Surface', opacite: [[0.1, 0], [0.25, 0.6], [2, 0.9]], couleur: [[0.1, 0.55, 0.42, 0.38], [0.5, 0.88, 0.74, 0.66], [1.2, 1, 0.96, 0.9]] },
  signal: { nom: 'Signal intense (vaisseaux)', opacite: [[0.65, 0], [1, 0.5], [2, 0.9]], couleur: [[0.65, 0.6, 0.1, 0.1], [1, 0.9, 0.35, 0.25], [1.6, 1, 0.92, 0.8]] },
  mip: { nom: 'MIP', mip: true, opacite: [[0.1, 0], [0.4, 0.4], [1.5, 1]], couleur: [[0.1, 0, 0, 0], [1.1, 1, 1, 1]] },
};

export const listeRendus = (modalite) => Object.entries(modalite === 'CT' ? CT : MR).map(([id, r]) => [r.nom, id]);

export function appliquerRendu(vue, id, modalite, fenetre) {
  vue.getDefaultActor().actor.setVisibility(id !== 'organes');
  if (id === 'organes') return;
  const ct = modalite === 'CT';
  const r = (ct ? CT : MR)[id];
  const valeur = ct ? (x) => x : (x) => fenetre.lower + x * (fenetre.upper - fenetre.lower);
  const { actor } = vue.getDefaultActor();
  const couleur = vtkColorTransferFunction.newInstance();
  for (const p of r.couleur) couleur.addRGBPoint(valeur(p[0]), ...p.slice(1));
  const opacite = vtkPiecewiseFunction.newInstance();
  for (const p of r.opacite) opacite.addPoint(valeur(p[0]), p[1]);
  const prop = actor.getProperty();
  prop.setRGBTransferFunction(0, couleur);
  prop.setScalarOpacity(0, opacite);
  prop.setScalarOpacityUnitDistance(0, 1.5);
  prop.setUseGradientOpacity(0, false);
  prop.setInterpolationTypeToLinear();
  prop.setShade(!r.mip);
  prop.setAmbient(0.25);
  prop.setDiffuse(0.8);
  prop.setSpecular(0.15);
  prop.setSpecularPower(12);
  const mapper = actor.getMapper();
  mapper.setBlendMode(r.mip ? Enums.BlendModes.MAXIMUM_INTENSITY_BLEND : Enums.BlendModes.COMPOSITE);
}
