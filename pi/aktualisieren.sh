#!/bin/bash
# Läuft auf dem Raspberry Pi (per Cron): holt die Pegelwerte, speichert sie im Archiv
# und lädt die geänderten Daten zu GitHub hoch. Das Hochladen stößt dort die
# Veröffentlichung der Seite an (Workflow "Daten aktualisieren und Seite veröffentlichen").
#
# Voraussetzungen: Projekt ist geklont, secret.json (NLWKN-Schlüssel) liegt im Projektordner,
# git push ist eingerichtet (Deploy-Key oder Token), Python 3.10 oder neuer.
# Anleitung: pi/ANLEITUNG.md

cd "$(dirname "$0")/.." || exit 1
PROJEKT="$(pwd)"
LOG="$PROJEKT/pi/aktualisieren.log"
SICHERUNG="$HOME/pegel-sicherung"

# Nie zwei Läufe gleichzeitig
exec 9>/tmp/pegel-aktualisieren.lock
flock -n 9 || exit 0

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

# Log klein halten (letzte 2000 Zeilen)
if [ -f "$LOG" ] && [ "$(wc -l < "$LOG")" -gt 4000 ]; then
  tail -n 2000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi
exec >> "$LOG" 2>&1

git_commit() {
  git -c user.name="pegel-pi" -c user.email="pegel-pi@users.noreply.github.com" "$@"
}

# Stand von GitHub übernehmen (der GitHub-Job schreibt ebenfalls ins Archiv).
# fetch.py ergänzt nur, deshalb gehen dabei keine Messwerte verloren.
auf_stand_bringen() {
  git fetch -q origin main && git reset -q --hard origin/main
}

holen_und_speichern() {
  python3 fetch.py || log "Hinweis: fetch.py meldete einen Fehler (siehe oben)"
  git add data
  if git diff --cached --quiet; then
    return 1          # nichts Neues
  fi
  git_commit commit -q -m "Daten aktualisiert (Pi)"
}

if ! auf_stand_bringen; then
  log "FEHLER: GitHub nicht erreichbar, Lauf abgebrochen"
  exit 1
fi

if ! holen_und_speichern; then
  log "Keine neuen Daten."
else
  if git push -q origin main; then
    log "Hochgeladen."
  else
    # Der GitHub-Job war schneller: neu aufsetzen und noch einmal
    log "Hochladen abgelehnt, zweiter Versuch ..."
    auf_stand_bringen && holen_und_speichern && git push -q origin main \
      && log "Hochgeladen (zweiter Versuch)." || log "FEHLER: Hochladen fehlgeschlagen"
  fi
fi

# Website (Strato): Einbettungsfassung bauen und per SFTP hochladen. Nur aktiv, wenn
# pi/website.conf existiert. Ein Fehler hier stört die GitHub-Aktualisierung oben nicht.
if [ -f "$PROJEKT/pi/website.conf" ]; then
  python3 website/bauen.py || log "Hinweis: website/bauen.py meldete einen Fehler"
  python3 website/hochladen.py || log "FEHLER: Hochladen zur Website fehlgeschlagen"
fi

# Eigene Sicherung des Archivs auf dem Pi: eine Kopie pro Tag, 30 Tage lang
mkdir -p "$SICHERUNG"
HEUTE="$SICHERUNG/duemmer-ost-$(date +%F).csv"
[ -f "$HEUTE" ] || { cp data/duemmer-ost.csv "$HEUTE" && log "Sicherung: $HEUTE"; }
find "$SICHERUNG" -name 'duemmer-ost-*.csv' -mtime +30 -delete
