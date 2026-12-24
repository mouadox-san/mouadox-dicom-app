"""Segmentation des organes avec TotalSegmentator.

Usage : segmenter.py <dossier de travail> <modèles> <réglages>
Lit volume.raw + meta.json (voxels et géométrie, sans identité du patient).
Écrit etiquettes.raw (même grille), organes.json et surfaces.bin.
"""
import json
import os
import sys
import traceback
from pathlib import Path

travail = Path(sys.argv[1])
modeles = Path(sys.argv[2])
reglages = Path(sys.argv[3])
os.environ["TOTALSEG_HOME_DIR"] = str(reglages)
poids = modeles / "nnunet" / "results"  # installation manuelle ; sinon, module fourni (chemins courts)
os.environ["TOTALSEG_WEIGHTS_PATH"] = str(poids if poids.exists() else modeles)


def etat(texte):
    tmp = travail / "etat.tmp"
    tmp.write_text(texte, encoding="utf-8")
    os.replace(tmp, travail / "etat.txt")


def desactiver_statistiques():
    """TotalSegmentator envoie sinon des statistiques d'usage à ses auteurs."""
    reglages.mkdir(parents=True, exist_ok=True)
    f = reglages / "config.json"
    c = json.loads(f.read_text()) if f.exists() else {"totalseg_id": "local", "prediction_counter": 0}
    c["send_usage_stats"] = False
    f.write_text(json.dumps(c, indent=4))


def surfaces(etiq, meta, noms):
    """Maillage lissé de chaque organe, en mm dans le repère du patient (LPS)."""
    import numpy as np
    from scipy import ndimage
    from skimage import measure

    pas = np.array(meta["spacing"])
    origine = np.array(meta["origin"])
    axes = np.array(meta["direction"]).reshape(3, 3)  # une ligne par axe i, j, k
    index, morceaux, position = [], [], 0
    for n, boite in enumerate(ndimage.find_objects(etiq), start=1):
        if boite is None or n not in noms:
            continue
        facteur = np.maximum(1, np.round(2.0 / pas)).astype(int)  # environ 2 mm
        debut = [max(0, b.start - 2 * f) for b, f in zip(boite, facteur)]
        fin = [min(s, b.stop + 2 * f) for b, f, s in zip(boite, facteur, etiq.shape)]
        bloc = etiq[tuple(slice(a, b) for a, b in zip(debut, fin))] == n
        bloc = ndimage.uniform_filter(bloc.astype(np.float32), size=tuple(int(f) for f in facteur), mode="constant")
        bloc = bloc[tuple(slice(int(f) // 2, None, int(f)) for f in facteur)]
        bloc = np.pad(ndimage.gaussian_filter(bloc, 0.7), 1)
        if bloc.max() <= 0.5:
            continue
        s, t, _, _ = measure.marching_cubes(bloc, 0.5)
        s = (s - 1) * facteur + facteur // 2 + np.array(debut)
        s = (origine + (s * pas) @ axes).astype("<f4")
        t = t.astype("<u4")
        index.append({"n": n, "debut": position, "sommets": len(s), "triangles": len(t)})
        for a in (s, t):
            b = a.tobytes()
            morceaux.append(b)
            position += len(b)
    (travail / "surfaces.bin").write_bytes(b"".join(morceaux))
    return index


def main():
    import nibabel as nib
    import numpy as np

    meta = json.loads((travail / "meta.json").read_text())
    desactiver_statistiques()
    etat("Démarrage de l'analyse…")
    import torch
    from totalsegmentator.map_to_binary import class_map
    from totalsegmentator.python_api import totalsegmentator

    gpu = torch.cuda.is_available()
    forme = tuple(meta["dimensions"])
    brut = np.fromfile(travail / "volume.raw", dtype=meta["type"])
    volume = brut.reshape(forme, order="F")
    # DICOM est en LPS, NIfTI en RAS : on inverse les axes x et y.
    affine = np.eye(4)
    affine[:3, :3] = np.array(meta["direction"]).reshape(3, 3).T * np.array(meta["spacing"])
    affine[:3, 3] = meta["origin"]
    affine = np.diag([-1, -1, 1, 1]) @ affine

    tache = "total_mr" if meta["modalite"] == "MR" else "total"
    etat("Segmentation des organes" + ("" if gpu else " sans carte graphique, ce sera long") + "…")
    img = nib.Nifti1Image(volume, affine)
    res = totalsegmentator(img, None, ml=True, fast=bool(meta["rapide"]), task=tache,
                           device="gpu" if gpu else "cpu", nr_thr_resamp=1, nr_thr_saving=1, quiet=True)
    if res.shape != forme or not np.allclose(res.affine, affine, atol=1e-2):
        raise RuntimeError("la segmentation n'est pas alignée avec l'examen")
    etiq = np.asarray(res.dataobj).astype(np.uint8)

    etat("Calcul des volumes et des surfaces…")
    noms = {int(k): v for k, v in class_map[tache].items()}
    voxel = float(np.prod(meta["spacing"])) / 1000
    plat = etiq.ravel(order="F")
    nombre = np.bincount(plat, minlength=256)
    somme = np.bincount(plat, weights=brut.astype(np.float64), minlength=256)
    # Un organe qui touche le bord de l'examen est coupé : son volume est partiel.
    # Les bords latéraux comptent aussi, car le champ peut être étroit.
    bords = set()
    for axe in range(3):
        for i in (0, -1):
            bords |= set(np.unique(np.take(etiq, i, axis=axe)).tolist())
    organes = [{"n": n, "nom": noms[n], "ml": round(int(nombre[n]) * voxel, 2),
                "moyenne": round(float(somme[n] / nombre[n]), 1), "partiel": n in bords}
               for n in sorted(noms) if nombre[n] > 0]
    plat.tofile(travail / "etiquettes.raw")
    index = surfaces(etiq, meta, noms)
    (travail / "organes.json").write_text(json.dumps({"tache": tache, "organes": organes, "surfaces": index}), encoding="utf-8")
    etat("pret")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        traceback.print_exc()
        etat("erreur:" + str(e)[:300])
        sys.exit(1)
