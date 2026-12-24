"""Envoi d'une planche à un reprographe (DICOM Basic Grayscale Print).

Usage : imprimer.py tester|envoyer <dossier>
Lit reglages.json et, pour l'envoi, planche.json et pages.raw (8 bits, niveaux de gris).
Écrit une seule ligne JSON : {"ok": bool, "message": str}
"""
import json
import sys
from pathlib import Path

from pydicom.dataset import Dataset
from pydicom.uid import generate_uid
from pynetdicom import AE
from pynetdicom.sop_class import (
    BasicFilmBox, BasicFilmSession, BasicGrayscaleImageBox, BasicGrayscalePrintManagementMeta,
    Printer, PrinterInstance, Verification,
)

META = BasicGrayscalePrintManagementMeta
ETATS = {"NORMAL": "prête", "WARNING": "avertissement", "FAILURE": "en panne"}


class Echec(Exception):
    pass


def verifier(statut, etape):
    """Accepte succès et avertissements (0x0001, 0x01xx, 0xBxxx) ; renvoie le code d'avertissement."""
    if not statut or "Status" not in statut:
        raise Echec(f"{etape} : l'imprimante n'a pas répondu")
    code = statut.Status
    if code == 0:
        return None
    if code == 1 or code >> 12 == 0xB or code in (0x0107, 0x0116):
        return f"{etape} : avertissement 0x{code:04X}"
    detail = statut.get("ErrorComment", "")
    raise Echec(f"{etape} : refus de l'imprimante (code 0x{code:04X}{', ' + detail if detail else ''})")


def connecter(r):
    ae = AE(ae_title=r["aeLocal"])
    ae.connection_timeout = 10
    ae.acse_timeout = 15
    ae.dimse_timeout = 90
    ae.network_timeout = 90
    ae.add_requested_context(META)
    ae.add_requested_context(Verification)
    assoc = ae.associate(r["ip"], r["port"], ae_title=r["aeImprimante"])
    if assoc.is_established:
        if not any(c.abstract_syntax == META for c in assoc.accepted_contexts):
            assoc.release()
            raise Echec("cet appareil répond, mais il n'accepte pas l'impression DICOM en niveaux de gris")
        return assoc
    if assoc.is_rejected:
        raise Echec("connexion refusée par l'imprimante : vérifie les deux AE Title, et que ce PC y est déclaré")
    raise Echec("imprimante injoignable : vérifie l'adresse IP, le port et le réseau")


def etat(assoc):
    statut, ds = assoc.send_n_get([0x21100010, 0x21100020, 0x21100030], Printer, PrinterInstance, meta_uid=META)
    if not statut or "Status" not in statut or statut.Status not in (0, 1, 0x0107) or ds is None:
        return "", ""
    return str(ds.get("PrinterStatus", "")), str(ds.get("PrinterStatusInfo", ""))


def decrire(code, info):
    if not code:
        return "état non communiqué"
    return ETATS.get(code, code) + (f" ({info})" if info and info != "NORMAL" else "")


def tester(r):
    assoc = connecter(r)
    try:
        return f"Connexion réussie, imprimante : {decrire(*etat(assoc))}."
    finally:
        assoc.release()


def envoyer(r, dossier):
    p = json.loads((dossier / "planche.json").read_text(encoding="utf-8"))
    l, h, n = p["largeur"], p["hauteur"], p["pages"]
    avis = []
    assoc = connecter(r)
    faits = 0
    try:
        code, info = etat(assoc)
        if code == "FAILURE":
            raise Echec(f"imprimante {decrire(code, info)}")
        if code == "WARNING":
            avis.append(f"imprimante : {decrire(code, info)}")

        session = Dataset()
        session.NumberOfCopies = p["copies"]
        session.PrintPriority = "MED"
        if r["support"]:
            session.MediumType = r["support"]
        if r["destination"]:
            session.FilmDestination = r["destination"]
        uid_session = generate_uid()
        statut, _ = assoc.send_n_create(session, BasicFilmSession, uid_session, meta_uid=META)
        avis.append(verifier(statut, "Session"))

        with open(dossier / "pages.raw", "rb") as f:
            for i in range(n):
                film = Dataset()
                film.ImageDisplayFormat = "STANDARD\\1,1"
                film.FilmOrientation = p["orientation"]
                film.FilmSizeID = p["film"]
                if r["lissage"]:
                    film.MagnificationType = r["lissage"]
                if r["densiteMax"]:
                    film.MaxDensity = r["densiteMax"]
                film.BorderDensity = "BLACK" if p["noir"] else "WHITE"
                ref = Dataset()
                ref.ReferencedSOPClassUID = BasicFilmSession
                ref.ReferencedSOPInstanceUID = uid_session
                film.ReferencedFilmSessionSequence = [ref]
                uid_film = generate_uid()
                statut, cree = assoc.send_n_create(film, BasicFilmBox, uid_film, meta_uid=META)
                avis.append(verifier(statut, f"Film {i + 1}"))
                if cree is None or not cree.get("ReferencedImageBoxSequence"):
                    raise Echec(f"Film {i + 1} : l'imprimante n'a pas préparé l'emplacement de l'image")

                image = Dataset()
                image.SamplesPerPixel = 1
                image.PhotometricInterpretation = "MONOCHROME2"
                image.Rows, image.Columns = h, l
                image.PixelAspectRatio = [1, 1]
                image.BitsAllocated = image.BitsStored = 8
                image.HighBit = 7
                image.PixelRepresentation = 0
                pixels = f.read(l * h)
                if len(pixels) != l * h:
                    raise Echec("planche incomplète")
                image.PixelData = pixels + b"\0" * (len(pixels) % 2)
                image["PixelData"].VR = "OB"
                boite = Dataset()
                boite.ImageBoxPosition = 1
                boite.Polarity = "NORMAL"
                boite.BasicGrayscaleImageSequence = [image]
                cible = cree.ReferencedImageBoxSequence[0].ReferencedSOPInstanceUID
                statut, _ = assoc.send_n_set(boite, BasicGrayscaleImageBox, cible, meta_uid=META)
                avis.append(verifier(statut, f"Image {i + 1}"))
                statut, _ = assoc.send_n_action(None, 1, BasicFilmBox, uid_film, meta_uid=META)
                avis.append(verifier(statut, f"Impression {i + 1}"))
                faits += 1
                assoc.send_n_delete(BasicFilmBox, uid_film, meta_uid=META)
        assoc.send_n_delete(BasicFilmSession, uid_session, meta_uid=META)
    except Echec as e:
        raise Echec(f"{e}. Films déjà acceptés : {faits} sur {n}") from e
    finally:
        if assoc.is_established:
            assoc.release()
    avis = [a for a in avis if a]
    s = "s" if n > 1 else ""
    return f"{n} film{s} accepté{s} par l'imprimante." + (f" À vérifier : {' ; '.join(avis)}." if avis else "")


if __name__ == "__main__":
    try:
        dossier = Path(sys.argv[2])
        r = json.loads((dossier / "reglages.json").read_text(encoding="utf-8"))
        rep = {"ok": True, "message": tester(r) if sys.argv[1] == "tester" else envoyer(r, dossier)}
    except Echec as e:
        rep = {"ok": False, "message": str(e)}
    except Exception as e:
        rep = {"ok": False, "message": f"erreur inattendue ({type(e).__name__}: {e})"}
    print(json.dumps(rep))
