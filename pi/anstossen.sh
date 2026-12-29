#!/bin/bash
# Läuft auf dem Raspberry Pi (per Cron): stößt nur den GitHub-Lauf an. GitHub holt die Werte dann selbst
# und veröffentlicht die App. Der Pi holt NICHTS von GitHub und führt keinen Code von dort aus.
#
# Läuft aus einer festen Kopie (~/pegel-anstoss/), die sich nie selbst ändert.
# Braucht einen GitHub-Token nur für dieses Projekt mit "Actions: Read and write" in ~/pegel-anstoss/token
# (chmod 600). Damit lassen sich Läufe starten, aber kein Code ändern. Anleitung: pi/ANLEITUNG.md

ORDNER="$(cd "$(dirname "$0")" && pwd)"
LOG="$ORDNER/anstossen.log"
ZIEL="https://api.github.com/repos/132Pippo/pegel-duemmer/actions/workflows/aktualisieren.yml/dispatches"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

# Log klein halten
if [ -f "$LOG" ] && [ "$(wc -l < "$LOG")" -gt 4000 ]; then
  tail -n 2000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi
exec >> "$LOG" 2>&1

TOKEN="$(tr -d '[:space:]' 2>/dev/null < "$ORDNER/token")"
if [ -z "$TOKEN" ]; then
  log "FEHLER: Token fehlt ($ORDNER/token)"
  exit 1
fi

# Der Token geht über die Standardeingabe an curl, damit er nicht in der Prozessliste steht
CODE="$(printf 'header = "Authorization: Bearer %s"\n' "$TOKEN" | curl --config - -sS -o /dev/null -w '%{http_code}' \
  --max-time 60 --retry 2 -X POST \
  -H "Accept: application/vnd.github+json" -H "User-Agent: pegel-pi" \
  -d '{"ref":"main"}' "$ZIEL")"

case "$CODE" in
  200|204) log "Angestoßen." ;;
  401)     log "FEHLER 401: Token ungültig oder abgelaufen" ; exit 1 ;;
  403|404) log "FEHLER $CODE: Token hat nicht die nötigen Rechte für dieses Projekt" ; exit 1 ;;
  *)       log "FEHLER: GitHub antwortet mit $CODE" ; exit 1 ;;
esac
