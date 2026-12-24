// Lecture des en-têtes DICOM et regroupement des fichiers par série.
import dicomParser from 'dicom-parser';

// Radiographies par projection : une image est une incidence complète, pas une coupe.
const PROJECTION = new Set(['CR', 'DX', 'DR', 'RG', 'IO', 'PX', 'MG', 'RF', 'XA']);

const DEBUT = 256 * 1024; // l'en-tête tient presque toujours dans ce volume

function decodeur(jeu = '') {
  if (jeu.includes('192')) return new TextDecoder('utf-8');
  if (jeu.includes('127')) return new TextDecoder('iso-8859-6'); // arabe
  return new TextDecoder('windows-1252');
}

function analyser(octets) {
  return dicomParser.parseDicom(octets, { untilTag: 'x7fe00010' });
}

async function lireEntete(fichier) {
  const debut = new Uint8Array(await fichier.slice(0, DEBUT).arrayBuffer());
  if (debut.length < 132 || String.fromCharCode(...debut.subarray(128, 132)) !== 'DICM') return null;
  let d;
  try {
    d = analyser(debut);
    if (!d.elements.x7fe00010 && fichier.size > DEBUT) throw new Error('en-tête tronqué');
  } catch {
    try {
      d = analyser(new Uint8Array(await fichier.arrayBuffer()));
    } catch {
      return null;
    }
  }
  // Un DICOMDIR ou un compte rendu n'a pas de pixels à afficher.
  if (!d.elements.x7fe00010 || !d.uint16('x00280010')) return null;

  const dec = decodeur(d.string('x00080005'));
  const texte = (tag) => {
    const e = d.elements[tag];
    if (!e || !e.length) return '';
    return dec.decode(d.byteArray.subarray(e.dataOffset, e.dataOffset + e.length)).replace(/\0/g, '').trim();
  };
  const nombres = (tag) => {
    const v = texte(tag).split('\\').map(parseFloat);
    return v.length && v.every(Number.isFinite) ? v : null;
  };
  return {
    fichier,
    serieUID: texte('x0020000e') || 'sans-uid',
    patient: texte('x00100010').replace(/\^+/g, ' ').trim(),
    patientId: texte('x00100020'),
    date: texte('x00080020'),
    etude: texte('x00081030'),
    serie: texte('x0008103e'),
    numSerie: texte('x00200011'),
    modalite: texte('x00080060'),
    etablissement: texte('x00080080'),
    espacement: texte('x00280030'),
    radio: PROJECTION.has(texte('x00080060')),
    region: texte('x00180015'),
    incidence: texte('x00185101'),
    cote: { L: 'gauche', R: 'droite', B: 'bilatéral' }[texte('x00200062') || texte('x00200060')] ?? '',
    sens: texte('x00200020').split('\\').filter(Boolean),
    photometrie: texte('x00280004'),
    lut: !!d.elements.x00283010,
    mas: nombres('x00181152')?.[0] ?? null,
    epaisseur: nombres('x00180050')?.[0] ?? null,
    kv: nombres('x00180060')?.[0] ?? null,
    centre: nombres('x00281050')?.[0] ?? null,
    largeur: nombres('x00281051')?.[0] ?? null,
    instance: nombres('x00200013')?.[0] ?? 0,
    position: nombres('x00200032'),
    orientation: nombres('x00200037'),
    pasConnu: ['x00280030', 'x00181164'].some((t) => nombres(t)?.length === 2 && nombres(t).every((v) => v > 0)),
    geometrie: nombres('x00200032')?.length === 3 && nombres('x00200037')?.length === 6,
    lignes: d.uint16('x00280010'),
    colonnes: d.uint16('x00280011'),
    images: parseInt(texte('x00280008'), 10) || 1,
  };
}

// Position de la coupe le long de l'axe perpendiculaire au plan de l'image.
function profondeur(c) {
  // Certains fichiers ont une position présente mais vide ou incomplète.
  if (c.position?.length !== 3 || c.orientation?.length !== 6) return null;
  const [a, b, d, e, f, g] = c.orientation;
  const n = [b * g - d * f, d * e - a * g, a * f - b * e];
  return n[0] * c.position[0] + n[1] * c.position[1] + n[2] * c.position[2];
}

export async function lireSeries(fichiers, progression) {
  const entetes = [];
  let suivant = 0;
  let faits = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (suivant < fichiers.length) {
      const f = fichiers[suivant++];
      try {
        const e = await lireEntete(f);
        if (e) entetes.push(e);
      } catch { /* fichier illisible : compté comme ignoré */ }
      progression(++faits, fichiers.length);
    }
  }));

  // Un topogramme peut partager l'UID des coupes : on sépare aussi par taille et orientation.
  const groupes = new Map();
  for (const [n, e] of entetes.entries()) {
    const o = e.orientation?.map((v) => v.toFixed(2)).join() ?? '';
    const cle = [e.serieUID, e.lignes, e.colonnes, o, e.photometrie, e.radio && e.images === 1 ? n : ''].join('|');
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(e);
  }
  const series = [...groupes.values()].map((coupes) => {
    for (const c of coupes) c.profondeur = profondeur(c);
    const spatial = coupes.every((c) => c.profondeur !== null)
      && new Set(coupes.map((c) => c.profondeur)).size === coupes.length;
    coupes.sort((a, b) => (spatial ? a.profondeur - b.profondeur : a.instance - b.instance));
    return { ...coupes[0], coupes };
  });
  series.sort((a, b) => a.date.localeCompare(b.date) || (+a.numSerie || 0) - (+b.numSerie || 0) || a.instance - b.instance);
  return { series, ignores: fichiers.length - entetes.length };
}
