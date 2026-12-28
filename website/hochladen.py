#!/usr/bin/env python3
"""Lädt den Ordner website/dist/ per SFTP auf den Webspace (läuft auf dem Raspberry Pi).

Es werden nur Dateien übertragen, deren Inhalt sich seit dem letzten erfolgreichen Hochladen
geändert hat (Vergleich über Prüfsummen, Stand in website/hochgeladen.json).

Zugangsdaten stehen in pi/website.conf (nur auf dem Pi, wird nie zu GitHub hochgeladen):
    host = SERVERNAME
    user = BENUTZERNAME
    password = PASSWORT
    pfad = .                # Zielordner; "." wenn der Zugang nur den Ordner "pegel" sieht
Der Servername steht bei Strato unter "SFTP & SSH". Kommentare stehen immer in einer eigenen Zeile.
Das Passwort wird lftp über die Standardeingabe übergeben, nie als Programmargument.

Aufruf:  python3 website/hochladen.py [--trocken]      (--trocken: nur anzeigen, nichts senden)
Beendet sich mit 0, wenn alles aktuell ist oder hochgeladen wurde, sonst mit 1.
Benötigt das Programm lftp (sudo apt install lftp).
Der Server-Schlüssel muss vorher einmal in ~/.ssh/known_hosts stehen (ssh-keyscan, siehe pi/ANLEITUNG.md);
ein unbekannter oder geänderter Schlüssel bricht ab, damit niemand das Passwort abfangen kann.
"""
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "website" / "dist"
STAND = ROOT / "website" / "hochgeladen.json"
KONFIG = ROOT / "pi" / "website.conf"


def konfig_lesen() -> dict:
    if not KONFIG.exists():
        print(f"Keine Zugangsdaten ({KONFIG.name}), Hochladen zur Website übersprungen.")
        sys.exit(0)
    cfg = {}
    for zeile in KONFIG.read_text(encoding="utf-8").splitlines():
        zeile = zeile.strip()
        if zeile and not zeile.startswith("#") and "=" in zeile:   # ein # im Passwort ist erlaubt
            k, v = zeile.split("=", 1)
            cfg[k.strip().lower()] = v.strip()
    fehlt = [k for k in ("host", "user", "password") if not cfg.get(k)]
    if fehlt:
        print(f"FEHLER: in {KONFIG.name} fehlt: {', '.join(fehlt)}", file=sys.stderr)
        sys.exit(1)
    cfg.setdefault("pfad", "pegel")
    return cfg


def pruefsumme(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def q(text: str) -> str:
    """Für lftp in Anführungszeichen setzen."""
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


def main():
    trocken = "--trocken" in sys.argv
    if not DIST.exists():
        print("FEHLER: website/dist fehlt, erst website/bauen.py ausführen", file=sys.stderr)
        return 1
    cfg = konfig_lesen()
    if not trocken and not shutil.which("lftp"):
        print("FEHLER: lftp ist nicht installiert (sudo apt install lftp)", file=sys.stderr)
        return 1

    alt = json.loads(STAND.read_text(encoding="utf-8")) if STAND.exists() else {}
    neu = {}
    geaendert = []
    for p in sorted(DIST.rglob("*")):
        if p.is_file():
            rel = p.relative_to(DIST).as_posix()
            neu[rel] = pruefsumme(p)
            if alt.get(rel) != neu[rel]:
                geaendert.append(rel)

    if not geaendert:
        print("Website: alles aktuell, nichts hochzuladen.")
        return 0
    print(f"Website: {len(geaendert)} von {len(neu)} Dateien geändert.")
    if trocken:
        for rel in geaendert:
            print("  ", rel)
        return 0

    ziel = cfg["pfad"].strip("/")
    befehle = ["set sftp:connect-program \"ssh -a -x -o StrictHostKeyChecking=yes\"",
               "set net:max-retries 2", "set net:timeout 30",
               f"open -u {q(cfg['user'])},{q(cfg['password'])} sftp://{cfg['host']}"]
    ordner = sorted({str(Path(rel).parent.as_posix()) for rel in geaendert} | {"."})
    for o in ordner:
        pfad = ziel if o == "." else f"{ziel}/{o}"
        if pfad and pfad != ".":
            befehle.append(f"mkdir -p {q(pfad)}")     # darf scheitern, wenn der Ordner schon da ist
    befehle.append("set cmd:fail-exit yes")           # ab hier bricht jeder Fehler beim Hochladen ab
    for rel in geaendert:
        sub = Path(rel).parent.as_posix()
        pfad = ziel if sub == "." else f"{ziel}/{sub}"
        befehle.append(f"put -O {q(pfad or '.')} {q(str(DIST / rel))}")
    befehle.append("bye")

    r = subprocess.run(["lftp"], input="\n".join(befehle) + "\n", text=True,
                       capture_output=True, timeout=900)
    if r.returncode != 0:
        # Ausgabe ohne Passwort ins Log
        meldung = (r.stdout + r.stderr).replace(cfg["password"], "***").strip()
        print(f"FEHLER: Hochladen zur Website fehlgeschlagen (lftp Code {r.returncode}):\n{meldung}",
              file=sys.stderr)
        return 1

    STAND.write_text(json.dumps(neu, indent=0), encoding="utf-8")
    print(f"Website: {len(geaendert)} Dateien hochgeladen.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
