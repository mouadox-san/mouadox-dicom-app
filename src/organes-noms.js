// Noms français et couleurs des structures de TotalSegmentator.
const NOMS = {
  spleen: 'Rate', kidney: 'Rein', gallbladder: 'Vésicule biliaire', liver: 'Foie', stomach: 'Estomac', pancreas: 'Pancréas',
  adrenal_gland: 'Glande surrénale', lung_upper_lobe: 'Lobe pulmonaire supérieur', lung_middle_lobe: 'Lobe pulmonaire moyen',
  lung_lower_lobe: 'Lobe pulmonaire inférieur', lung: 'Poumon', esophagus: 'Œsophage', trachea: 'Trachée', thyroid_gland: 'Thyroïde',
  small_bowel: 'Intestin grêle', duodenum: 'Duodénum', colon: 'Côlon', urinary_bladder: 'Vessie', prostate: 'Prostate', kidney_cyst: 'Kyste rénal',
  sacrum: 'Sacrum', vertebrae: 'Vertèbres', heart: 'Cœur', aorta: 'Aorte', pulmonary_vein: 'Veine pulmonaire',
  brachiocephalic_trunk: 'Tronc brachio-céphalique', subclavian_artery: 'Artère subclavière', common_carotid_artery: 'Artère carotide commune',
  brachiocephalic_vein: 'Veine brachio-céphalique', atrial_appendage: 'Auricule', superior_vena_cava: 'Veine cave supérieure',
  inferior_vena_cava: 'Veine cave inférieure', portal_vein_and_splenic_vein: 'Veines porte et splénique', iliac_artery: 'Artère iliaque commune',
  iliac_vena: 'Veine iliaque commune', humerus: 'Humérus', scapula: 'Scapula', clavicula: 'Clavicule', femur: 'Fémur', hip: 'Os coxal', spinal_cord: 'Moelle épinière',
  gluteus_maximus: 'Muscle grand fessier', gluteus_medius: 'Muscle moyen fessier', gluteus_minimus: 'Muscle petit fessier',
  autochthon: 'Muscles érecteurs du rachis', iliopsoas: 'Muscle ilio-psoas', brain: 'Encéphale', skull: 'Crâne', sternum: 'Sternum',
  costal_cartilages: 'Cartilages costaux', intervertebral_discs: 'Disques intervertébraux', quadriceps_femoris: 'Quadriceps',
  thigh_medial_compartment: 'Loge médiale de la cuisse', thigh_posterior_compartment: 'Loge postérieure de la cuisse', sartorius: 'Muscle sartorius',
};
const FEMININ = /^(Glande|Veine|Artère|Scapula|Clavicule|Loge|Auricule)/;

export function nomFrancais(nom) {
  let m = nom.match(/^rib_(left|right)_(\d+)$/);
  if (m) return `Côte ${m[2]} ${m[1] === 'left' ? 'gauche' : 'droite'}`;
  m = nom.match(/^vertebrae_(\w+)$/);
  if (m) return `Vertèbre ${m[1]}`;
  m = nom.match(/^(.*?)_(left|right)$/);
  const racine = NOMS[m ? m[1] : nom] ?? (m ? m[1] : nom).replaceAll('_', ' ');
  if (!m) return racine;
  return `${racine} ${m[2] === 'left' ? 'gauche' : FEMININ.test(racine) ? 'droite' : 'droit'}`;
}

const GROUPES = [
  ['Côtes et sternum', /^rib_|sternum|costal/],
  ['Rachis', /vertebrae|sacrum|spinal|intervertebral/],
  ['Cœur et vaisseaux', /heart|aorta|vein|vena|artery|trunk|atrial/],
  ['Poumons et voies aériennes', /lung|trachea/],
  ['Muscles', /gluteus|autochthon|iliopsoas|quadriceps|thigh|sartorius/],
  ['Autres os', /humerus|scapula|clavicula|femur|hip|skull/],
];
export const ORDRE_GROUPES = ['Organes', 'Poumons et voies aériennes', 'Cœur et vaisseaux', 'Rachis', 'Côtes et sternum', 'Autres os', 'Muscles'];
export const groupeDe = (nom) => GROUPES.find(([, r]) => r.test(nom))?.[0] ?? 'Organes';

const FIXES = {
  liver: [170, 85, 60], spleen: [150, 70, 120], heart: [205, 60, 60], aorta: [230, 45, 45], stomach: [230, 160, 120], pancreas: [240, 200, 90],
  gallbladder: [90, 170, 80], urinary_bladder: [240, 220, 110], brain: [225, 180, 170], trachea: [130, 210, 225],
  portal_vein_and_splenic_vein: [70, 120, 220], inferior_vena_cava: [60, 90, 200], superior_vena_cava: [80, 110, 225],
};
export function couleurDe(nom, n) {
  if (FIXES[nom]) return FIXES[nom];
  if (/^kidney_(left|right)$/.test(nom)) return nom.endsWith('left') ? [200, 95, 75] : [215, 115, 60];
  if (/rib_|sternum|humerus|scapula|clavicula|femur|hip|skull|sacrum/.test(nom)) return [225 - (n % 4) * 8, 212 - (n % 5) * 8, 180 - (n % 3) * 10];
  const t = (n * 137.5) % 360; // teintes bien séparées
  const f = (k) => { const a = (k + t / 30) % 12; return Math.round(255 * (0.6 - 0.28 * Math.max(-1, Math.min(a - 3, 9 - a, 1)))); };
  return [f(0), f(8), f(4)];
}
