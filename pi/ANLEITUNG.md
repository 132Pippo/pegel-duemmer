# Pegel Dümmer auf dem Raspberry Pi

Der Pi holt regelmäßig die Pegelwerte, speichert sie im Archiv (`data/`) und lädt sie zu
GitHub hoch. Dadurch wird die Seite https://132pippo.github.io/pegel-duemmer/ sofort neu
veröffentlicht. Der GitHub-Job bleibt als Reserve bestehen.

## Was der Pi dafür braucht

- Python 3.10 oder neuer (`python3 --version`), `git`, `flock` und `cron`
- das Projekt als Klon: `https://github.com/132Pippo/pegel-duemmer`
- den NLWKN-Schlüssel in `secret.json` (siehe Schritt 2)
- die Berechtigung, zu GitHub hochzuladen (siehe Schritt 3)

## Einrichtung

### 1. Projekt holen
Das Projekt ist öffentlich, geklont wird zuerst ohne Schlüssel:

    git clone https://github.com/132Pippo/pegel-duemmer.git
    cd pegel-duemmer
    chmod +x pi/aktualisieren.sh

Nach Schritt 3 (Deploy-Key) muss die Adresse auf SSH umgestellt werden, sonst scheitert
das Hochladen:

    git remote set-url origin git@github.com:132Pippo/pegel-duemmer.git
    git fetch origin   # prüft, dass der Zugang funktioniert

### 2. NLWKN-Schlüssel eintragen (macht der Nutzer selbst, nicht im Chat)
Im Projektordner die Datei `secret.json` anlegen:

    {"subscription_key": "HIER-DEN-SCHLÜSSEL-EINTRAGEN"}

Die Datei steht in `.gitignore` und darf nie hochgeladen werden.

### 3. Zugang zum Hochladen (Deploy-Key, nur für dieses Projekt)
Auf dem Pi:

    ssh-keygen -t ed25519 -f ~/.ssh/pegel_deploy -N "" -C "pegel-pi"
    cat ~/.ssh/pegel_deploy.pub

Den ausgegebenen **öffentlichen** Schlüssel trägt der Nutzer auf GitHub ein:
Projekt `pegel-duemmer` > Settings > Deploy keys > Add deploy key, Haken bei
**Allow write access** setzen. Dann auf dem Pi in `~/.ssh/config` ergänzen:

    Host github.com
      IdentityFile ~/.ssh/pegel_deploy
      IdentitiesOnly yes

Prüfen: `ssh -T git@github.com` meldet sich mit dem Projektnamen.
(Den privaten Schlüssel `~/.ssh/pegel_deploy` niemals weitergeben.)

### 4. Probelauf

    ./pi/aktualisieren.sh
    tail pi/aktualisieren.log

Erwartet: "Hochgeladen." oder "Keine neuen Daten." und eine Zeile "Sicherung: ...".
Ein Hochladen löst auf GitHub unter "Actions" einen Lauf aus, danach ist die Seite aktuell.

### 5. Automatisch alle 30 Minuten
`crontab -e` und diese Zeile ergänzen (Pfad anpassen):

    */30 * * * * /home/PI-BENUTZER/pegel-duemmer/pi/aktualisieren.sh

Die Schnittstelle liefert nur die **letzten 30 Tage**. Fällt der Pi länger aus, entstehen
Lücken im Archiv. Läuft er wieder, holt `fetch.py` die letzten 30 Tage automatisch nach.

## Wo liegt was

- Archiv (Pegel, 15-Minuten-Werte): `data/duemmer-ost.csv`
- Protokoll: `pi/aktualisieren.log`
- eigene Sicherung auf dem Pi: `~/pegel-sicherung/` (eine Kopie pro Tag, 30 Tage lang)

## Regeln für Claude auf dem Pi

- Keinen Schlüssel und keine `secret.json` in Chat, Log, Commits oder Ausgaben zeigen.
- Nur `data/` hochladen, nie `secret.json` oder andere Dateien ändern, außer der Nutzer will es.
- Bei Fehlern erst `pi/aktualisieren.log` lesen und dem Nutzer berichten.

## Website (Strato) automatisch aktualisieren

Der Lauf baut zusätzlich die Einbettungsfassung (`website/bauen.py`) und lädt geänderte Dateien per SFTP
in den Ordner `pegel` des Webspace (`website/hochladen.py`). Das ist nur aktiv, wenn `pi/website.conf` existiert.

1. SFTP-Programm installieren: `sudo apt install lftp`
2. Zugangsdaten eintragen (selbst, nie im Chat zeigen):
   ```
   cp pi/website.conf.beispiel pi/website.conf
   chmod 600 pi/website.conf
   nano pi/website.conf
   ```
   Beim Strato-Zugang, der nur den Ordner `pegel` sieht: `pfad = .`
3. Server-Schlüssel von Strato einmal merken (sonst bricht das Hochladen aus Sicherheitsgründen ab):
   `ssh-keyscan -t ed25519,rsa ssh.strato.de >> ~/.ssh/known_hosts`
4. Probelauf: `python3 website/bauen.py && python3 website/hochladen.py --trocken`, dann `bash pi/aktualisieren.sh` und `tail pi/aktualisieren.log`.

`pi/website.conf` steht in `.gitignore` und darf nie hochgeladen werden. Ein Fehler beim Hochladen zur Website stört die GitHub-Aktualisierung nicht.
