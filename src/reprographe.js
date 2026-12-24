// Envoi de la planche à un reprographe par DICOM Print, via le serveur local.
const $ = (id) => document.getElementById(id);
let modifie = false;
let confirmation = null; // le second clic envoie réellement

const dire = (t) => { $('rpEtat').textContent = t; };
async function demander(action, options) {
  const r = await fetch(`/api/imprimante/${action}`, { method: 'POST', ...options }).catch(() => null);
  if (!r) throw new Error('le serveur local ne répond pas, relance Visualiseur.bat');
  const j = await r.json();
  if (!j.ok) throw new Error(j.message);
  return j;
}
const lire = () => JSON.stringify(Object.fromEntries(new FormData($('rpForme'))));
function remplir(r) {
  for (const [k, v] of Object.entries(r)) if ($('rpForme').elements[k]) $('rpForme').elements[k].value = v;
  modifie = false;
}
function annulerConfirmation() {
  clearTimeout(confirmation);
  confirmation = null;
  $('rpEnvoyer').textContent = 'Envoyer au reprographe';
}
async function pendant(faire) {
  const boutons = [$('rpEnvoyer'), $('rpTester'), $('rpForme').querySelector('[type=submit]')];
  boutons.forEach((b) => { b.disabled = true; });
  try { await faire(); } catch (e) { console.error(e); dire(`Échec : ${e.message}.`.replace(/\.\.$/, '.')); } finally { boutons.forEach((b) => { b.disabled = false; }); }
}

export function installerReprographe({ occupe, nombrePages, rasteriser, film }) {
  fetch('/api/imprimante').then((r) => r.json()).then(({ disponible, reglages }) => {
    $('rpAbsent').hidden = disponible;
    $('rpForme').hidden = $('rpEnvoyer').hidden = !disponible;
    remplir(reglages);
  }).catch(() => { $('repro').hidden = true; });
  $('rpForme').oninput = () => { modifie = true; annulerConfirmation(); };
  $('rpForme').onsubmit = (e) => {
    e.preventDefault();
    pendant(async () => { remplir((await demander('reglages', { body: lire() })).reglages); dire('Réglages enregistrés.'); });
  };
  $('rpTester').onclick = () => $('rpForme').reportValidity() && pendant(async () => {
    dire('Connexion…');
    dire((await demander('tester', { body: lire() })).message);
  });
  $('rpEnvoyer').onclick = () => {
    const n = nombrePages();
    if (occupe() || !n) { dire('La planche est vide.'); return; }
    if (modifie) { dire("Enregistre d'abord les réglages modifiés."); return; }
    if (!$('rpForme').reportValidity()) return;
    const copies = Math.min(20, Math.max(1, Math.round(+$('rpCopies').value) || 1));
    if (!confirmation) {
      const total = n * copies;
      $('rpEnvoyer').textContent = `Confirmer : imprimer ${total} film${total > 1 ? 's' : ''} ?`;
      confirmation = setTimeout(annulerConfirmation, 8000);
      return;
    }
    annulerConfirmation();
    pendant(async () => {
      const { corps, ...taille } = await rasteriser(+$('rpForme').elements.dpi.value, dire);
      dire('Envoi au reprographe…');
      const r = await demander('envoyer', { headers: { 'X-Planche': encodeURIComponent(JSON.stringify({ ...taille, ...film(), copies })) }, body: corps });
      dire(r.message);
    });
  };
}
