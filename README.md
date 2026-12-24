<p align="center"><img src="public/logo.svg" width="112" alt="Logo de Mouadox DICOM App"></p>
<h1 align="center">Mouadox DICOM App</h1>
<p align="center">Visualiseur DICOM en français pour Windows : scanner, IRM et radiographies, 3D, segmentation des organes et impression de clichés.</p>

> **Version sous développement.** Ce logiciel n'est pas un dispositif médical validé.

*In English: a Windows DICOM viewer with a French interface. It opens CT, MR and plain radiographs locally, with multiplanar and 3D views, automatic organ segmentation, film layout and DICOM Print. Under development, not a validated medical device.*

## Démonstration

[![Aperçu animé de l'application](docs/apercu.gif)](docs/demonstration.mp4)

L'aperçu est accéléré 5 fois. **[Voir la vidéo complète (2 min 19 s)](docs/demonstration.mp4)**

L'attente de la segmentation y est accélérée, et le reprographe est simulé. Tous les examens montrés sont publics.

## Sommaire

- [Fonctions](#fonctions)
- [Captures d'écran](#captures-décran)
- [Installation](#installation)
- [Premiers pas](#premiers-pas)
- [Raccourcis](#raccourcis)
- [Confidentialité](#confidentialité)
- [Limites](#limites)
- [Développement](#développement)
- [Crédits](#crédits)
- [Licence](#licence)

## Fonctions

| Domaine | Ce que fait l'application |
|---|---|
| **Lecture** | Scanners, IRM et radiographies standard, y compris plusieurs formats compressés. Ouverture d'un dossier ou glisser-déposer. |
| **Contraste** | Réglage à la souris, fenêtres prêtes (parenchyme, médiastin, abdomen, foie, cerveau, os, rochers), courbe du fabricant pour les radios. |
| **Mesures** | Distance, angle, ellipse, rectangle et densité (en HU au scanner). |
| **Trois plans** | Axial, sagittal et coronal avec repère commun, coupes obliques, MIP, MinIP et moyenne. |
| **3D** | Os, peau, vaisseaux sur examen injecté, MIP ; rendus adaptés à l'IRM. |
| **Comparaison** | Côtés droit et gauche côte à côte, synchronisés en miroir, par exemple pour les rochers. |
| **Segmentation** | Jusqu'à 117 structures au scanner et 50 en IRM, avec volumes, contours, surfaces 3D et export CSV. |
| **Impression** | Planche de clichés sur A4, A3 ou film, vers une imprimante, en PDF ou par DICOM Print. |

## Captures d'écran

**Segmentation des organes : volumes, contours et surfaces 3D**

![Organes segmentés sur un scanner abdominal](docs/segmentation.jpg)

**Trois plans et rendu 3D**

![Coupes axiale, sagittale et coronale avec un rendu 3D des os](docs/trois-plans.jpg)

| Radiographie standard | Planche et reprographe |
|---|---|
| ![Radiographie de l'avant-bras](docs/radiographie.jpg) | ![Planche de clichés prête à imprimer](docs/planche.jpg) |

**Comparaison droite / gauche**

![Les deux côtés d'une IRM cérébrale côte à côte](docs/comparaison.jpg)

## Installation

Il faut Windows 64 bits. Les fichiers se trouvent dans [Releases](../../releases).

### Application complète, avec la segmentation

1. Télécharge dans **le même dossier** l'installateur `Mouadox-DICOM-App-Installation-….exe` et les cinq paquets `Segmentation-….7z`, sans les décompresser.
2. Vérifie qu'il reste au moins 8 Go libres.
3. Lance l'installateur : il décompresse lui-même les paquets.

Python et Internet ne sont pas nécessaires. Une carte NVIDIA accélère la segmentation ; sans elle, le calcul se fait sur le processeur.

### Sans la segmentation

- Lance l'installateur seul : il propose de continuer sans les paquets.
- Ou utilise `Mouadox-DICOM-App-Portable-….exe`, qui s'ouvre sans installation.

> Windows peut afficher « Windows a protégé votre ordinateur », car l'application n'est pas signée. Clique sur **Informations complémentaires**, puis **Exécuter quand même**.

## Premiers pas

1. **Ouvre un examen** avec **Ouvrir un dossier**, ou glisse le dossier dans la fenêtre.
2. **Choisis une série** à gauche, puis fais défiler les coupes avec la molette.
3. **Règle le contraste** à la souris ou avec la liste **Fenêtre**.
4. **Clique sur 3 plans et 3D** pour les reconstructions. Les boutons **Comparer droite / gauche** et **Segmenter les organes** apparaissent en bas.
5. **Clique sur Ajouter à la planche** pour garder une vue, puis sur **Planche** pour la mettre en page et l'imprimer.

Le mode d'emploi complet est dans [LISEZMOI.md](LISEZMOI.md).

## Raccourcis

| Action | Souris ou touche |
|---|---|
| Changer de coupe | Molette, flèches, Page haut / bas |
| Zoomer / Déplacer | Clic droit / clic molette maintenu, ou Z / P |
| Contraste | W |
| Distance / Angle | D / A |
| Ellipse / Rectangle / Densité | E / T / H |
| Lecture automatique | Espace |
| Inverser / Réinitialiser | I / R |

## Confidentialité

- Les images sont lues et calculées sur l'ordinateur ; elles ne sont pas envoyées sur Internet.
- Le nom du patient n'est pas transmis au module de segmentation, et ses statistiques d'usage sont désactivées.
- **DICOM Print** envoie les films sur le réseau sans chiffrement, avec l'identité si la case est cochée. Utilise-le seulement sur le réseau du service, avec son accord.
- **Masquer l'identité** cache le nom à l'écran, sans modifier les fichiers.

## Limites

- Les contours automatiques peuvent être faux : vérifie-les toujours sur les coupes.
- Sur une radiographie, une distance `Proj` est mesurée au niveau du détecteur, donc agrandie. En `px`, le fichier ne donne pas la taille des pixels.
- La 3D demande des coupes parallèles et régulières. Les fichiers à plusieurs images et le statif incliné ne sont pas acceptés.
- Les mesures disparaissent quand on ouvre un autre examen ou qu'on ferme l'application.
- DICOM Print a été testé avec une imprimante simulée, pas avec un vrai reprographe.
- L'installation n'a été testée que sur un seul PC.

## Développement

Il faut [Node.js](https://nodejs.org) et Windows.

```powershell
npm install
npm run build
npm start
```

Ouvre ensuite `http://127.0.0.1:5181`, ou double-clique sur `Visualiseur.bat`.

| Commande | Résultat |
|---|---|
| `npm run dev` | Interface seule, rechargée à chaque modification |
| `npm run app` | Application Windows, après `npm run build` |
| `npm run installateur` | Installateur et version portable dans `installateur/` |

| Dossier | Contenu |
|---|---|
| `src/` | Interface : lecture DICOM, vues, mesures, planche |
| `application/` | Fenêtre Windows et installateur |
| `segmentation/` | Calcul des organes et préparation du module |
| `impression/` | Envoi DICOM Print |
| `serveur.mjs` | Serveur local, accessible seulement depuis le PC |

L'envoi DICOM Print et la segmentation demandent des modules supplémentaires : voir [Modifier le programme](LISEZMOI.md#modifier-le-programme).

## Crédits

- **Affichage :** [Cornerstone3D](https://github.com/cornerstonejs/cornerstone3D), [vtk.js](https://github.com/Kitware/vtk-js)
- **Application :** [Electron](https://github.com/electron/electron)
- **Segmentation :** [TotalSegmentator](https://github.com/wasserth/TotalSegmentator) ([article](https://doi.org/10.1148/ryai.230024)), [nnU-Net](https://github.com/MIC-DKFZ/nnUNet), [PyTorch](https://github.com/pytorch/pytorch)
- **Impression DICOM :** [pynetdicom](https://github.com/pydicom/pynetdicom)
- **Images de la démonstration :** [The Cancer Imaging Archive](https://www.cancerimagingarchive.net), collections [Pancreas-CT](https://doi.org/10.7937/K9/TCIA.2016.tNB1kqBU) (CC BY 3.0), [ReMIND](https://doi.org/10.7937/3RAG-D070), CMB-MML, VAREPOP-APOLLO, RIDER Pilot et COVID-19-NY-SBU (CC BY 4.0). Images recadrées et annotées dans l'application.

Licences complètes : [LICENCES-TIERS.txt](LICENCES-TIERS.txt).

## Licence

Le code est sous licence [MIT](LICENSE). Les composants tiers et les images de la démonstration gardent leur propre licence.
