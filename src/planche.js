// Planche de clichés : capture des vues, mise en page, puis impression ou PDF.
import * as cs from '@cornerstonejs/core';
import { directions } from './outils.js';
import { installerReprographe } from './reprographe.js';

const $ = (id) => document.getElementById(id);
const FORMATS = { A4: [210, 297], A3: [297, 420], f20: [203, 254], f25: [254, 305], f28: [279, 356], f35: [356, 432] }; // mm
const GRILLES = [[1, 1], [1, 2], [2, 2], [2, 3], [3, 3], [3, 4], [4, 5], [5, 6], [2, 4]]; // en portrait : colonnes, rangées
const MAX = 120;
let cliches = [];
let hote; // fonctions fournies par main.js
let occupe = false;

/* ---------- Capture ---------- */
const rendu = (element, faire) => new Promise((ok) => {
  const fin = () => { clearTimeout(t); element.removeEventListener(cs.Enums.Events.IMAGE_RENDERED, fin); requestAnimationFrame(ok); };
  const t = setTimeout(fin, 1500);
  element.addEventListener(cs.Enums.Events.IMAGE_RENDERED, fin);
  faire();
});

// Rapport largeur / hauteur qui garde toute l'image visible, sans bandes noires inutiles.
function cadre(vue, element) {
  const [l, h] = [element.clientWidth, element.clientHeight];
  const b = vue.getDefaultActor().actor.getBounds();
  let demi = 0;
  for (let i = 0; i < 8; i++) {
    const [x] = vue.worldToCanvas([b[i & 1], b[2 + ((i >> 1) & 1)], b[4 + ((i >> 2) & 1)]]);
    demi = Math.max(demi, Math.abs(x - l / 2));
  }
  return Math.min(l / 2, Math.max(demi, h * 0.3)) / (h / 2);
}

// Agrandit la vue hors de l'écran le temps des captures, pour une impression nette.
async function agrandir({ element, moteur, cellule, vue, carre }, taille, travail) {
  const scene = $('scene');
  const echelle = vue.getCamera().parallelScale;
  const reduction = Math.min(1, element.clientWidth / element.clientHeight); // cliché carré : garde le champ choisi
  const ratio = carre ? 1 : taille.ajuste ? cadre(vue, element) : element.clientWidth / element.clientHeight;
  const cote = taille.px / (devicePixelRatio || 1);
  const [l, h] = ratio >= 1 ? [cote, cote / ratio] : [cote * ratio, cote];
  const etaitGrand = cellule?.classList.contains('grand');
  const autres = cellule ? [...cellule.parentElement.children].filter((x) => x !== cellule && x.classList.contains('grand')) : [];
  autres.forEach((x) => x.classList.remove('grand'));
  cellule?.classList.add('grand');
  scene.style.cssText = `position:fixed;left:0;top:0;width:${Math.round(l)}px;height:${Math.round(h)}px;z-index:-1`;
  try {
    await rendu(element, () => {
      moteur.resize(true, true);
      if (carre) vue.setCamera({ parallelScale: echelle * reduction });
      moteur.render();
    });
    return await travail();
  } finally {
    scene.style.cssText = '';
    if (!etaitGrand) cellule?.classList.remove('grand');
    autres.forEach((x) => x.classList.add('grand'));
    if (carre) vue.setCamera({ parallelScale: echelle });
    moteur.resize(true, true);
    moteur.render();
  }
}

async function dessinSvg(element, l, h) {
  const svg = element.querySelector('.svg-layer');
  if (!svg || !svg.querySelector('line,path,ellipse,circle,rect,text,polyline')) return null;
  const copie = svg.cloneNode(true);
  copie.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copie.setAttribute('viewBox', `0 0 ${element.clientWidth} ${element.clientHeight}`);
  copie.setAttribute('width', l);
  copie.setAttribute('height', h);
  copie.style.cssText = '';
  const im = new Image();
  im.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copie))}`;
  await im.decode();
  return im;
}

async function capturer(source) {
  const { vue, element } = source;
  const origine = vue.getCanvas();
  const toile = document.createElement('canvas');
  const l = toile.width = origine.width;
  const h = toile.height = origine.height;
  const c = toile.getContext('2d');
  c.fillStyle = '#000';
  c.fillRect(0, 0, l, h);
  c.drawImage(origine, 0, 0);
  const svg = await dessinSvg(element, l, h);
  if (svg) c.drawImage(svg, 0, 0, l, h);

  const u = Math.max(l, h) / 100;
  c.font = `600 ${u * 3.6}px "Segoe UI",sans-serif`;
  c.lineWidth = u * 0.7;
  c.lineJoin = 'round';
  const ecrire = (t, x, y, aligne, base) => {
    c.textAlign = aligne;
    c.textBaseline = base;
    c.strokeStyle = '#000';
    c.strokeText(t, x, y);
    c.fillStyle = '#fff';
    c.fillText(t, x, y);
  };
  if (source.oriente) {
    const [haut, droite, bas, gauche] = directions(vue, source.sens);
    ecrire(haut, l / 2, u * 1.5, 'center', 'top');
    ecrire(bas, l / 2, h - u * 1.5, 'center', 'bottom');
    ecrire(droite, l - u * 1.5, h / 2, 'right', 'middle');
    ecrire(gauche, u * 1.5, h / 2, 'left', 'middle');
  }
  if (source.titre) ecrire(source.titre(), u * 1.5, u * 1.5, 'left', 'top');
  if (source.echelle) {
    // Règle graduée en centimètres : elle reste juste quelle que soit la taille d'impression.
    const parMm = h / (2 * vue.getCamera().parallelScale);
    const cm = [10, 5, 2, 1].find((x) => x * 10 * parMm < h * 0.45);
    if (cm) {
      const long = cm * 10 * parMm;
      const x = l - u * 2;
      const y = h - u * 7;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x, y - long);
      for (let i = 0; i <= cm; i++) {
        c.moveTo(x, y - (i * long) / cm);
        c.lineTo(x - u * (i % cm ? 1.2 : 2.2), y - (i * long) / cm);
      }
      c.strokeStyle = '#000';
      c.lineWidth = u * 0.9;
      c.stroke();
      c.strokeStyle = '#fff';
      c.lineWidth = u * 0.35;
      c.stroke();
      c.font = `600 ${u * 2.8}px "Segoe UI",sans-serif`;
      c.lineWidth = u * 0.6;
      ecrire(`${cm} cm`, l - u * 1.5, h - u * 2, 'right', 'bottom');
    }
  }
  const blob = await new Promise((ok) => toile.toBlob(ok, 'image/png'));
  if (!blob) throw new Error('mémoire insuffisante');
  return { url: URL.createObjectURL(blob), legende: source.legende(), examen: source.examen() };
}

function verifierPlace(n) {
  if (cliches.length + n <= MAX) return true;
  hote.message(`La planche est limitée à ${MAX} clichés.`, 5000);
  return false;
}

// Ajoute ce qui est affiché : la coupe, la vue agrandie, ou les quatre vues.
export async function ajouterVues() {
  const sources = hote.sources({ visibles: true });
  if (occupe || !sources.length || !verifierPlace(sources.length)) return;
  occupe = true;
  const retablir = hote.preparer();
  try {
    for (const s of sources) cliches.push(await agrandir(s, { px: 1200 }, () => capturer(s)));
    hote.message(`Ajouté à la planche (${cliches.length}).`, 2000);
  } catch (e) {
    console.error(e);
    hote.message(`Le cliché n'a pas pu être ajouté : ${e.message}.`, 6000);
  } finally {
    retablir();
    occupe = false;
    actualiser();
  }
}

// Ajoute des coupes régulièrement espacées, avec le zoom et la fenêtre affichés.
async function remplir() {
  const s = hote.sources({}).find((x) => x.id === $('plSource').value);
  if (occupe || !s) return;
  const borne = (id, d) => Math.min(s.total, Math.max(1, Math.round(+$(id).value) || d));
  const [a, b] = [borne('plDe', 1), borne('plA', s.total)].sort((x, y) => x - y);
  const n = Math.min(b - a + 1, Math.max(1, Math.round(+$('plNombre').value) || 1));
  const vues = s.paires ?? [s];
  if (!verifierPlace(n * vues.length)) { $('plEtat').textContent = `Maximum ${MAX} clichés.`; return; }
  occupe = true;
  $('plRemplir').disabled = $('plImprimer').disabled = true;
  const retablir = hote.preparer();
  const depart = s.position();
  const lie = s.lier?.(true);
  const lots = vues.map(() => []);
  let erreur = '';
  try {
    for (const [k, vueAPrendre] of vues.entries()) await agrandir(vueAPrendre, { px: 1000, ajuste: true }, async () => {
      for (let i = 0; i < n && $('planche').open; i++) {
        $('plEtat').textContent = `Capture ${k * n + i + 1} / ${n * vues.length}…`;
        const coupe = n === 1 ? Math.round((a + b) / 2) : Math.round(a + (i * (b - a)) / (n - 1));
        await s.aller(coupe - 1);
        await rendu(vueAPrendre.element, () => vueAPrendre.vue.render());
        if (s.position() !== coupe - 1) throw new Error(`la coupe ${coupe} est illisible`);
        lots[k].push(await capturer(vueAPrendre));
      }
    });
  } catch (e) {
    console.error(e);
    erreur = `Capture interrompue : ${e.message}.`;
  } finally {
    // Par paires : droite, gauche, droite, gauche… Une paire incomplète est écartée.
    const complets = Math.min(...lots.map((x) => x.length));
    for (let i = 0; i < complets; i++) for (const x of lots) cliches.push(x[i]);
    for (const x of lots) for (const c of x.slice(complets)) URL.revokeObjectURL(c.url);
    await s.aller(depart);
    s.lier?.(lie);
    retablir();
    occupe = false;
    $('plRemplir').disabled = false;
    $('plEtat').textContent = erreur;
    actualiser();
  }
}

/* ---------- Mise en page ---------- */
const el = (nom, classe, texte) => {
  const e = document.createElement(nom);
  if (classe) e.className = classe;
  if (texte) e.textContent = texte;
  return e;
};
function reglages() {
  const paysage = $('plSens').value === 'paysage';
  const [x, y] = GRILLES[+$('plGrille').value];
  const [l, h] = FORMATS[$('plFormat').value];
  return { colonnes: paysage ? y : x, rangees: paysage ? x : y, largeur: paysage ? h : l, hauteur: paysage ? l : h, blanc: $('plFond').value === 'blanc' };
}
const resume = (l, nom) => (l.length > 2 ? `${l.length} ${nom}` : l.join(' / '));
function entete(lot, page, pages) {
  const e = el('div', 'fEntete');
  const uniques = (f) => [...new Set(lot.map(f).filter(Boolean))];
  const titre = $('plTitre').value.trim();
  const patients = uniques((c) => c.examen.patient);
  const gauche = el('div');
  gauche.append(el('b', '', titre || resume(uniques((c) => c.examen.etude), 'examens') || 'Examen'));
  if ($('plIdentite').checked) {
    gauche.append(el('span', '', patients.length > 1 ? 'Plusieurs patients' : [patients[0], uniques((c) => c.examen.patientId)[0]].filter(Boolean).join(' · ')));
  }
  const droite = el('div');
  droite.append(el('span', '', [uniques((c) => c.examen.modalite).join(' / '), $('plIdentite').checked ? resume(uniques((c) => c.examen.date), 'dates') : ''].filter(Boolean).join(' · ')));
  droite.append(el('span', '', `Page ${page} / ${pages}`));
  e.append(gauche, droite);
  return e;
}
function deplacer(i, pas) {
  const j = i + pas;
  if (j < 0 || j >= cliches.length) return;
  [cliches[i], cliches[j]] = [cliches[j], cliches[i]];
  actualiser();
}
function supprimer(i) {
  URL.revokeObjectURL(cliches[i].url);
  cliches.splice(i, 1);
  actualiser();
}
function pages(commandes) {
  const r = reglages();
  const n = r.colonnes * r.rangees;
  const total = Math.max(1, Math.ceil(cliches.length / n));
  return Array.from({ length: total }, (_, p) => {
    const lot = cliches.slice(p * n, (p + 1) * n);
    const f = el('div', `feuille${r.blanc ? ' blanc' : ''}`);
    f.style.cssText = `width:${r.largeur}mm;height:${r.hauteur}mm`;
    const grille = el('div', 'fGrille');
    grille.style.cssText = `grid-template:repeat(${r.rangees},minmax(0,1fr))/repeat(${r.colonnes},minmax(0,1fr))`;
    grille.style.fontSize = `${Math.max(1.9, Math.min(3.4, r.largeur / r.colonnes / 26))}mm`;
    const plusieurs = new Set(cliches.map((c) => c.examen.patient)).size > 1;
    lot.forEach((c, k) => {
      const i = p * n + k;
      const fig = el('figure');
      const im = el('img');
      im.src = c.url;
      im.alt = c.legende;
      fig.append(im);
      if ($('plLegendes').checked) fig.append(el('figcaption', '', [plusieurs && $('plIdentite').checked ? c.examen.patient : '', c.legende].filter(Boolean).join(' · ')));
      if (commandes) {
        const b = el('div', 'fCommandes');
        for (const [t, titre, f2, off] of [['←', 'Reculer', () => deplacer(i, -1), i === 0], ['→', 'Avancer', () => deplacer(i, 1), i === cliches.length - 1], ['×', 'Retirer', () => supprimer(i), false]]) {
          const x = el('button', '', t);
          x.title = titre;
          x.setAttribute('aria-label', `${titre} le cliché ${i + 1}`);
          x.disabled = off;
          x.onclick = f2;
          b.append(x);
        }
        fig.append(b);
      }
      grille.append(fig);
    });
    f.append(entete(lot, p + 1, total), grille, el('div', 'fPied', 'Version sous développement'));
    return f;
  });
}
function ajusterApercu() {
  const { largeur } = reglages();
  const mm = 96 / 25.4;
  $('plApercu').style.setProperty('--z', Math.min(1.2, Math.max(0.2, ($('plApercu').clientWidth - 40) / (largeur * mm))));
}
function actualiser() {
  $('voirPlanche').textContent = cliches.length ? `Planche (${cliches.length})` : 'Planche';
  if (!$('planche').open) return;
  $('plVider').disabled = !cliches.length;
  $('plImprimer').disabled = $('plPdf').disabled = !cliches.length || occupe;
  ajusterApercu();
  $('plApercu').replaceChildren(...pages(true));
}

function remplirSources() {
  const l = hote.sources({}).filter((s) => s.aller);
  $('plSource').replaceChildren(...l.map((s) => new Option(s.nom, s.id)));
  $('plBloc').hidden = !l.length;
  choisirSource();
}
function choisirSource() {
  const s = hote.sources({}).find((x) => x.id === $('plSource').value);
  if (!s) return;
  $('plDe').max = $('plA').max = s.total;
  $('plDe').value = 1;
  $('plA').value = s.total;
}
function nombreParPage() {
  const r = reglages();
  $('plNombre').value = r.colonnes * r.rangees;
}
export function ouvrirPlanche() {
  $('plIdentite').checked = !hote.identiteMasquee();
  remplirSources();
  $('plEtat').textContent = '';
  $('planche').showModal();
  actualiser();
}

async function imprimer(pdf = false) {
  const r = reglages();
  const zone = $('impression');
  zone.replaceChildren(...pages(false));
  $('pageImpression').textContent = `@page{size:${r.largeur}mm ${r.hauteur}mm;margin:0}`;
  // Les images doivent être décodées, sinon des cases peuvent sortir vides.
  await Promise.all([...zone.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  const titre = document.title;
  document.title = 'Planche de clichés';
  try {
    // Dans l'application installée, l'impression passe par Electron.
    if (window.bureau) $('plEtat').textContent = await window.bureau[pdf ? 'pdf' : 'imprimer']({ largeur: r.largeur, hauteur: r.hauteur });
    else window.print();
  } catch (e) {
    $('plEtat').textContent = `L'impression a échoué : ${e.message}`;
  } finally {
    document.title = titre;
    if (window.bureau) zone.replaceChildren();
  }
}
addEventListener('afterprint', () => $('impression').replaceChildren());

// Dessine les pages en niveaux de gris, à la résolution demandée, pour le reprographe.
async function rasteriser(dpi, progression) {
  const zone = $('impression');
  zone.replaceChildren(...pages(false));
  zone.classList.add('mesure');
  const lots = [];
  const k = dpi / 96;
  let [l, h] = [0, 0];
  try {
    const feuilles = [...zone.children];
    for (const [n, f] of feuilles.entries()) {
      progression(`Préparation du film ${n + 1} / ${feuilles.length}…`);
      const o = f.getBoundingClientRect();
      l = Math.round(o.width * k);
      h = Math.round(o.height * k);
      const toile = document.createElement('canvas');
      toile.width = l;
      toile.height = h;
      const c = toile.getContext('2d', { willReadFrequently: true });
      if (!c) throw new Error('mémoire insuffisante, baisse la résolution');
      c.imageSmoothingQuality = 'high';
      c.fillStyle = getComputedStyle(f).backgroundColor;
      c.fillRect(0, 0, l, h);
      const boite = (e) => { const r = e.getBoundingClientRect(); return [(r.left - o.left) * k, (r.top - o.top) * k, r.width * k, r.height * k]; };
      for (const im of f.querySelectorAll('img')) {
        await im.decode();
        const [x, y, a, b] = boite(im);
        c.fillStyle = '#000';
        c.fillRect(x, y, a, b);
        const e = Math.min(a / im.naturalWidth, b / im.naturalHeight);
        c.drawImage(im, x + (a - im.naturalWidth * e) / 2, y + (b - im.naturalHeight * e) / 2, im.naturalWidth * e, im.naturalHeight * e);
      }
      for (const t of f.querySelectorAll('b,span,figcaption,.fPied')) {
        const s = getComputedStyle(t);
        const [x, y, a, b] = boite(t);
        const taille = parseFloat(s.fontSize) * k;
        c.font = `${s.fontWeight} ${taille}px ${s.fontFamily}`;
        c.fillStyle = s.color;
        c.textBaseline = 'bottom';
        c.textAlign = s.textAlign === 'center' ? 'center' : s.textAlign === 'right' ? 'right' : 'left';
        c.fillText(t.textContent, { center: x + a / 2, right: x + a, left: x }[c.textAlign], y + b, a);
      }
      const px = c.getImageData(0, 0, l, h).data;
      const gris = new Uint8Array(l * h);
      for (let i = 0, j = 0; i < gris.length; i++, j += 4) gris[i] = (px[j] * 299 + px[j + 1] * 587 + px[j + 2] * 114 + 500) / 1000;
      toile.width = toile.height = 0;
      lots.push(gris);
      await new Promise((ok) => setTimeout(ok));
    }
  } finally {
    zone.classList.remove('mesure');
    zone.replaceChildren();
  }
  return { corps: new Blob(lots), pages: lots.length, largeur: l, hauteur: h };
}
const nombrePages = () => { const r = reglages(); return Math.ceil(cliches.length / (r.colonnes * r.rangees)); };

export function viderPlanche() {
  const n = cliches.length;
  for (const c of cliches) URL.revokeObjectURL(c.url);
  cliches = [];
  actualiser();
  return n;
}

export function installerPlanche(fonctions) {
  hote = fonctions;
  GRILLES.forEach(([c, r], i) => $('plGrille').add(new Option(`${c * r} cliché${c * r > 1 ? 's' : ''} (${c} × ${r})`, i)));
  $('plGrille').value = 5;
  nombreParPage();
  for (const id of ['plFormat', 'plSens', 'plFond', 'plIdentite', 'plLegendes']) $(id).onchange = actualiser;
  $('plTitre').oninput = actualiser;
  $('plGrille').onchange = () => { nombreParPage(); actualiser(); };
  $('plSource').onchange = choisirSource;
  $('plRemplir').onclick = remplir;
  $('plVider').onclick = viderPlanche;
  $('plImprimer').onclick = () => imprimer();
  $('plPdf').onclick = () => imprimer(true);
  if (window.bureau) {
    $('plPdf').hidden = false;
    $('plImprimer').textContent = 'Imprimer';
  }
  installerReprographe({
    occupe: () => occupe,
    nombrePages,
    rasteriser,
    film: () => ({
      film: { A4: 'A4', A3: 'A3', f20: '8INX10IN', f25: '10INX12IN', f28: '11INX14IN', f35: '14INX17IN' }[$('plFormat').value],
      orientation: $('plSens').value === 'paysage' ? 'LANDSCAPE' : 'PORTRAIT',
      noir: $('plFond').value === 'noir',
    }),
  });
  $('plFermer').onclick = () => $('planche').close();
  $('ajouterPlanche').onclick = ajouterVues;
  $('voirPlanche').onclick = ouvrirPlanche;
  new ResizeObserver(() => $('planche').open && ajusterApercu()).observe($('plApercu'));
}
