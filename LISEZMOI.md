# Mouadox DICOM App

**Version sous développement.** Ce logiciel n'est pas un dispositif médical validé.

## Installer
**Application complète, avec segmentation (Windows 64 bits)** : garde ces fichiers dans le même dossier, puis lance l'installateur. Il faut 8 Go libres.
- `Mouadox-DICOM-App-Installation-….exe`
- `Segmentation-1-python.7z`, `2-calcul`, `3-calcul`, `4-modeles-scanner`, `5-modeles-irm`

L'installateur décompresse lui-même les paquets `.7z`. S'ils manquent, il propose d'installer l'application sans la segmentation.

**Version portable** : elle s'ouvre sans installation, sans la segmentation.

Windows peut afficher « Windows a protégé votre ordinateur », car le fichier n'est pas signé : clique sur **Informations complémentaires**, puis **Exécuter quand même**.

**Depuis le code** : installe Node.js, puis `npm install` et `npm run build`. Double-clique ensuite sur `Visualiseur.bat`, qui s'ouvre dans le navigateur ; garde la fenêtre noire ouverte.

Clique sur **Ouvrir un dossier** et choisis un examen, ou glisse le dossier dans la fenêtre. Les images restent sur ton ordinateur.

## Commandes
| Action | Souris ou touche |
|---|---|
| Changer de coupe | Molette, flèches, Page haut / bas, Début / Fin |
| Zoomer | Clic droit maintenu, ou Z |
| Déplacer | Clic molette maintenu, ou P |
| Contraste | W |
| Distance / Angle | D / A |
| Ellipse / Rectangle / Densité | E / T / H |
| Lecture automatique | Espace |
| Inverser / Réinitialiser | I / R |

Angle : trace le premier côté en glissant, puis déplace la souris et clique.

## Radiographies standard
Les radios (CR, DX, mammographies…) s'ouvrent comme les scanners. Chaque incidence apparaît séparément dans la liste, avec la région, l'incidence et le côté s'ils sont indiqués.

- **Courbe du fabricant** : contraste prévu par l'appareil, proposé si le fichier le contient. **Automatique** : contraste calculé sur l'image.
- **Lettres D / G** : elles viennent du fichier. Si elles manquent, fie-toi au marqueur visible sur le cliché.
- **Mesures** : `Proj` veut dire « mesuré au niveau du détecteur », donc agrandi par rapport à l'anatomie réelle ; `ERMF` veut dire corrigé selon la géométrie de l'appareil. En `px`, le fichier ne donne pas la taille des pixels.

## Trois plans et 3D
Clique sur **3 plans et 3D** pour afficher les coupes axiale, sagittale et coronale, avec un rendu 3D.

- **Repère (C)** : clique sur un point pour l'afficher dans les trois plans. Tourne les lignes pour une coupe oblique.
- **Projection** : MIP (vaisseaux, os), MinIP (air, bronches) ou moyenne, avec l'épaisseur au choix.
- **Rendu 3D** : os, os et peau transparente, peau, vaisseaux (examen injecté), MIP. Glisse pour tourner, molette pour zoomer.
- **Agrandir** : affiche une seule vue en grand.

## Comparer droite / gauche (rochers, hanches…)
1. Dans **3 plans et 3D**, clique avec l'outil **Repère** au centre d'un rocher.
2. Clique sur **Comparer droite / gauche** : ce rocher et son symétrique s'affichent côte à côte. Le côté droit du patient est à gauche de l'écran.
3. Choisis la fenêtre **Rochers (4000 / 700)**, le plan (axial, coronal, sagittal) et le champ.

Coupes, zoom et déplacement sont synchronisés en miroir. Si la tête est penchée, décoche **Synchroniser**, ajuste un seul côté, puis recoche : le décalage est conservé.
Dans la planche, choisis « Droite et gauche, par paires » avec 2, 4 ou 8 clichés par page pour les aligner deux par deux.
La comparaison utilise une seule série qui contient les deux côtés. Deux séries séparées (un rocher chacune) ne peuvent pas être affichées côte à côte.

## Segmenter les organes
Dans **3 plans et 3D**, clique sur **Segmenter les organes**. Le calcul se fait sur ton ordinateur ; le nom du patient n'est pas transmis au module.

- **Rapide (3 mm)** suffit le plus souvent. **Précis (1,5 mm)** est plus long et demande plus de mémoire : ferme les autres programmes avant.
- La liste à gauche donne le volume de chaque structure. Coche ou décoche pour afficher ou cacher. Passe la souris sur un volume pour voir l'intensité moyenne (en HU pour un scanner).
- `*` : la structure touche le bord de l'examen, donc son volume est partiel.
- **Exporter (CSV)** crée un tableau qui s'ouvre dans Excel.
- Les contours sont automatiques et peuvent être faux : vérifie-les toujours sur les coupes.

La segmentation est incluse dans l'installation complète et marche sans Internet. Une carte NVIDIA l'accélère, surtout en mode précis ; sans elle, le calcul se fait sur le processeur.
En cas d'échec, regarde `%APPDATA%\mouadox-dicom-app\segmentation\dernier-journal.txt`.

## Planche de clichés et impression
1. **Ajouter à la planche** ajoute la vue affichée, avec son zoom, sa fenêtre et ses mesures. En mode 3 plans, les quatre vues sont ajoutées, ou seulement celle qui est agrandie.
2. **Planche** ouvre la mise en page : clichés par page, papier (A4, A3 ou film), orientation, fond noir ou blanc, titre, légendes, identité.
3. **Ajouter ces coupes** remplit la planche avec des coupes régulièrement espacées, par exemple 12 coupes de la 20 à la 170.
4. Passe la souris sur un cliché pour le déplacer (← →) ou le retirer (×).
5. Imprime ou enregistre en PDF. Dans le navigateur, garde « Graphiques d'arrière-plan » cochée pour un fond noir.

La règle en centimètres à droite de chaque coupe reste juste quelle que soit la taille d'impression.
La planche est vidée quand tu ouvres un autre examen, pour ne pas mélanger deux patients.

### Envoyer à un reprographe (DICOM Print)
Dans la planche, ouvre **Reprographe DICOM** et remplis les réglages donnés par le service informatique ou de radiologie :

| Réglage | Rôle |
|---|---|
| Adresse IP, port | Ceux de l'imprimante (souvent 104) |
| AE Title de l'imprimante | Son nom DICOM, majuscules comprises |
| AE Title de ce PC | À faire déclarer sur l'imprimante si elle filtre les appareils |
| Résolution | 300 dpi convient en général ; vérifie la notice |
| Support, sortie, lissage, densité | Laisse « Défaut de l'imprimante » en cas de doute |

**Enregistrer les réglages**, puis **Tester la connexion** (rien n'est imprimé). Choisis le format de film chargé dans l'imprimante, puis **Envoyer** : un second clic confirme le nombre de films.
Les réglages sont conservés et restent modifiables à tout moment.
Les films sont envoyés en niveaux de gris, avec l'identité si la case est cochée, et sans chiffrement : utilise seulement le réseau du service, avec son accord.
Testé avec une imprimante simulée, pas avec un vrai reprographe.

## Limites
- La 3D demande des coupes parallèles et régulières. S'il en manque, le programme refuse plutôt que de donner des mesures fausses.
- « Rendu 3D » sur une IRM : surface, signal intense ou MIP. L'IRM n'a pas d'échelle fixe comme les HU, le résultat dépend donc de la séquence.
- La 3D n'accepte pas les fichiers qui contiennent plusieurs images, ni un statif incliné.
- Avec une projection, la surface et la densité sont calculées sur la coupe centrale, pas sur l'image projetée.
- Les mesures disparaissent quand on ferme la page ou qu'on ouvre un autre examen.
- « Masquer l'identité » cache le nom à l'écran seulement ; les fichiers ne changent pas.

## Modifier le programme
Le code est dans `src`, le serveur local dans `serveur.mjs`, l'application Windows dans `application`.
- `npm run build` : version pour `Visualiseur.bat`
- `npm run installateur` : installateur et version portable, dans `installateur/`

Pour refaire les paquets de segmentation (Python 3.13) :
1. `python -m venv D:\module\python`, puis avec ce Python : `pip install torch --index-url https://download.pytorch.org/whl/cu126` et `pip install TotalSegmentator`.
2. Télécharge les modèles « total » et « total_mr » dans `D:\module\modeles` (une segmentation dans chaque mode suffit). Depuis le code, indique `D:/module` dans `segmentation/config.json` (exemple : `config.exemple.json`).
3. `python segmentation/preparer.py D:\module D:\complet\seg` avec le Python du module, puis `python application/paquets.py <7za.exe> D:\complet D:\livraison`.
4. `npm run installateur`, puis place l'installateur dans `D:\livraison`.

Pour inclure l'envoi DICOM Print dans l'installateur, crée d'abord l'exécutable avec `pip install pyinstaller pynetdicom`, puis :
`pyinstaller --onedir --console --name imprimer --distpath impression impression/imprimer.py`

## Bibliothèques
Cornerstone3D, dicomParser et Vite (licence MIT), vtk.js (BSD-3-Clause), Electron (MIT). Textes complets : `LICENCES-TIERS.txt`.
Segmentation : TotalSegmentator (Apache 2.0), nnU-Net (Apache 2.0) et PyTorch. Impression DICOM : pynetdicom et pydicom (MIT). TotalSegmentator n'est pas un dispositif médical.
Si tu utilises ses résultats dans un travail, cite : Wasserthal et al., Radiology: Artificial Intelligence, https://doi.org/10.1148/ryai.230024
(pour l'IRM : https://doi.org/10.1148/radiol.241613) et nnU-Net.

## Examens publics utilisés pour les tests
Ils ne sont pas inclus dans le projet.
- IRM : « Samples of MR Images » v1.0.0, PhysioNet, https://doi.org/10.13026/C2001G (ODC-By 1.0)
- The Cancer Imaging Archive : ReMIND, https://doi.org/10.7937/3RAG-D070 (CC BY 4.0) ; Pancreas-CT, https://doi.org/10.7937/K9/TCIA.2016.tNB1kqBU (CC BY 3.0)
- Radiographies, The Cancer Imaging Archive : collections CMB-MML, VAREPOP-APOLLO, RIDER Pilot et COVID-19-NY-SBU (CC BY 4.0), https://www.cancerimagingarchive.net
- Fichiers compressés : jeu de test de pydicom, https://github.com/pydicom/pydicom

## Licence
Le code de Mouadox DICOM App est sous licence MIT : voir `LICENSE`. Les composants tiers gardent leur propre licence.
