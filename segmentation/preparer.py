"""Rassemble un module de segmentation transportable (Python + TotalSegmentator + modèles).

Usage : <environnement>/python.exe preparer.py <dossier du module actuel> <dossier de sortie>
Lancer avec le Python de l'environnement où TotalSegmentator est installé.
"""
import json
import os
import shutil
import subprocess
import sys
from importlib import metadata
from pathlib import Path

source, sortie = Path(sys.argv[1]), Path(sys.argv[2])
base = Path(sys.base_prefix)
if sortie.exists():
    sys.exit("Le dossier de sortie existe déjà.")


def copier(de, vers, exclure=lambda rel: False):
    """Liens physiques si possible : rapide et sans place supplémentaire."""
    for racine, dossiers, fichiers in os.walk(de):
        rel = Path(racine).relative_to(de)
        dossiers[:] = [d for d in dossiers if d not in ("__pycache__", "__MACOSX") and not exclure(rel / d)]
        (vers / rel).mkdir(parents=True, exist_ok=True)
        for f in fichiers:
            if exclure(rel / f):
                continue
            try:
                os.link(Path(racine) / f, vers / rel / f)
            except OSError:
                shutil.copy2(Path(racine) / f, vers / rel / f)


python = sortie / "python"
python.mkdir(parents=True)
for f in base.iterdir():
    if f.suffix.lower() in (".exe", ".dll") or f.name == "LICENSE.txt":
        shutil.copy2(f, python / f.name)
copier(base / "DLLs", python / "DLLs")
inutiles = {"site-packages", "test", "idlelib", "tkinter", "turtledemo", "ensurepip"}
copier(base / "Lib", python / "Lib", lambda r: len(r.parts) == 1 and r.name in inutiles)
paquets = source / "python" / "Lib" / "site-packages"
copier(paquets, python / "Lib" / "site-packages",
       lambda r: r.name == "datasets_for_integration_tests" or r.parts[0] in ("pip", "torch") and (r.parts[0] == "pip" or r.suffix == ".lib" or r.parts[1:2] == ("include",)))
# Bibliothèques Visual C++ : absentes de certains PC, à placer à côté de python.exe.
systeme = Path(os.environ["SystemRoot"]) / "System32"
for nom in ("msvcp140.dll", "msvcp140_1.dll", "msvcp140_2.dll", "msvcp140_atomic_wait.dll", "vcruntime140.dll", "vcruntime140_1.dll", "concrt140.dll", "vcomp140.dll"):
    if (systeme / nom).exists():
        shutil.copy2(systeme / nom, python / nom)
    else:
        print("absent :", nom)
copier(source / "modeles" / "nnunet" / "results", sortie / "modeles",
       lambda r: r.name.startswith("._") or r.name == ".DS_Store" or r.name.startswith("training_log"))

lignes = ["Composants Python du module de segmentation\n"]
for d in sorted(metadata.distributions(path=[str(paquets)]), key=lambda d: d.metadata["Name"].lower()):
    m = d.metadata
    lic = m.get("License-Expression") or next((c.split(" :: ")[-1] for c in m.get_all("Classifier") or [] if c.startswith("License ::")), None) or (m.get("License") or "voir le paquet").split("\n")[0][:80]
    lignes.append(f"{m['Name']} {d.version} : {lic}")
lignes.append("\nLes textes complets sont dans python/Lib/site-packages/*.dist-info.\nBibliothèques CUDA : licence NVIDIA. Modèles TotalSegmentator « total » et « total_mr » : Apache 2.0.")
(sortie / "LICENCES.txt").write_text("\n".join(lignes), encoding="utf-8")
# Compilation sans chemin personnel, pour un premier lancement rapide.
subprocess.run([str(python / "python.exe"), "-m", "compileall", "-q", "-j", "0", "-s", str(sortie),
                "--invalidation-mode", "unchecked-hash", str(python / "Lib")], stdout=subprocess.DEVNULL)
print("termine", json.dumps({"fichiers": sum(len(f) for _, _, f in os.walk(sortie))}))
