"""Compresse le module de segmentation en paquets de moins de 2 Go, à poser à côté de l'installateur.

Usage : paquets.py <7za.exe> <dossier contenant seg> <dossier de sortie>
Écrit aussi application/paquets.nsh (liste et tailles exactes, vérifiées à l'installation).
"""
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sept, source, sortie = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
torch = "seg/python/Lib/site-packages/torch/lib"
gros = [f"{torch}/{f}" for f in ("torch_cuda.dll", "cublasLt64_12.dll", "cublas64_12.dll", "torch_cpu.dll")]
calcul = [f"{torch}/{f.name}" for f in sorted((source / torch).glob("*.dll")) if f"{torch}/{f.name}" not in gros]
res = "seg/modeles"
irm = [f"{res}/{d.name}" for d in sorted((source / res).iterdir()) if d.name.startswith("Dataset85")]
scanner = [f"{res}/{d.name}" for d in sorted((source / res).iterdir()) if d.name.startswith("Dataset29")]
paquets = {
    "1-python": (["seg/python", "seg/LICENCES.txt"], gros + calcul),
    "2-calcul": (gros, []),
    "3-calcul": (calcul, []),
    "4-modeles-scanner": (scanner, []),
    "5-modeles-irm": (irm, []),
}
sortie.mkdir(parents=True, exist_ok=True)


def compresser(nom):
    inclus, exclus = paquets[nom]
    f = sortie / f"Segmentation-{nom}.7z"
    if not f.exists():
        niveau = "-mx=1" if "modeles" in nom else "-mx=5"  # les modèles ne se compressent presque pas
        partiel = f.with_suffix(".partiel")
        subprocess.run([sept, "a", "-t7z", niveau, "-md=32m", "-mmt=4", "-bso0", "-bsp0", str(partiel), *inclus, *[f"-x!{e}" for e in exclus]], cwd=source, check=True)
        subprocess.run([sept, "t", "-bso0", "-bsp0", str(partiel)], check=True)
        partiel.rename(f)
    print(f.name, round(f.stat().st_size / 1e6), "Mo", flush=True)
    return f


with ThreadPoolExecutor(2) as groupe:
    fichiers = list(groupe.map(compresser, paquets))
lignes = ["; Fichier produit par paquets.py", "!macro paquetsSegmentation ACTION"]
for f in fichiers:
    if f.stat().st_size >= 2**31 - 1:
        sys.exit(f"{f.name} dépasse 2 Go")
    lignes.append(f'  !insertmacro ${{ACTION}} "{f.name}" {f.stat().st_size}')
lignes.append("!macroend")
(Path(__file__).parent / "paquets.nsh").write_text("\n".join(lignes) + "\n", encoding="utf-8")
