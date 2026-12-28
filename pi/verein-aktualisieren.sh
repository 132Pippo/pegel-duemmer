#!/bin/bash
# Eigenständiger Lauf NUR für die Vereins-Website (Strato). Kein git, kein GitHub:
# holt die Werte, baut die Einbettungsfassung und lädt geänderte Dateien per SFTP hoch.
# Läuft in einer eigenen Kopie des Projekts (z. B. ~/pegel-verein), die nicht mit GitHub
# verbunden ist und sich nie selbst aktualisiert. Anleitung: pi/ANLEITUNG.md, Abschnitt "Vereins-Website".

cd "$(dirname "$0")/.." || exit 1
PROJEKT="$(pwd)"
LOG="$PROJEKT/pi/verein.log"
SICHERUNG="$HOME/pegel-verein-sicherung"

exec 9>/tmp/pegel-verein.lock
flock -n 9 || exit 0

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

if [ -f "$LOG" ] && [ "$(wc -l < "$LOG")" -gt 4000 ]; then
  tail -n 2000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi
exec >> "$LOG" 2>&1

PEGEL_OHNE_REGATTEN=1 python3 fetch.py || log "Hinweis: fetch.py meldete einen Fehler (siehe oben)"
# Nur hochladen, wenn der Bau geklappt hat (sonst wäre der Ordner unvollständig)
if python3 website/bauen.py; then
  python3 website/hochladen.py || log "FEHLER: Hochladen zur Website fehlgeschlagen"
else
  log "FEHLER: website/bauen.py fehlgeschlagen, nichts hochgeladen"
fi

# Eigene Sicherung des Archivs: eine Kopie pro Tag, 30 Tage lang
mkdir -p "$SICHERUNG"
HEUTE="$SICHERUNG/duemmer-ost-$(date +%F).csv"
[ -f "$HEUTE" ] || { cp data/duemmer-ost.csv "$HEUTE" && log "Sicherung: $HEUTE"; }
find "$SICHERUNG" -name 'duemmer-ost-*.csv' -mtime +30 -delete
