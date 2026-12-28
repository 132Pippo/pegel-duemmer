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

## Vereins-Website (Strato): eigener, von GitHub unabhängiger Lauf

Die Vereins-Website läuft getrennt von der Pegelapp. Sie hat eine **eigene Kopie** des Projekts auf dem Pi
(`~/pegel-verein`), ohne Verbindung zu GitHub: kein `git`, kein Nachladen von Code, kein Deploy-Key.
Der Lauf `pi/verein-aktualisieren.sh` holt die Werte selbst, baut die Einbettungsfassung und lädt geänderte
Dateien per SFTP zu Strato. Die Pegelapp (`pi/aktualisieren.sh`, GitHub) bleibt davon unberührt.

Einrichtung (einmalig, auf dem Pi):
1. Kopie anlegen, ohne `.git`:
   `cp -r ~/projekte/pegel/pegel-duemmer ~/pegel-verein && rm -rf ~/pegel-verein/.git`
2. Die Kopie enthält `secret.json` und, falls schon angelegt, `pi/website.conf`. Fehlt sie:
   `cp pi/website.conf.beispiel pi/website.conf` und selbst ausfüllen (Servername, Benutzer, Passwort, `pfad = .`).
   Im **Original** darf keine `pi/website.conf` liegen (`mv` nach `pi/website.conf.alt`).
3. `chmod 600 ~/pegel-verein/secret.json ~/pegel-verein/pi/website.conf`
4. SFTP-Programm und Server-Schlüssel (einmalig, vor dem Probelauf): `sudo apt install lftp`, dann
   `ssh-keyscan -t ed25519,rsa SERVERNAME >> ~/.ssh/known_hosts`
5. Probelauf: `bash ~/pegel-verein/pi/verein-aktualisieren.sh`, dann `tail ~/pegel-verein/pi/verein.log`
6. Cron: zweite Zeile ergänzen, `*/30 * * * * /bin/bash /home/BENUTZER/pegel-verein/pi/verein-aktualisieren.sh`

Änderungen am Projekt gelangen nicht von selbst in die Kopie. Neue Dateien werden von Hand hineinkopiert.
`pi/website.conf` steht in `.gitignore` und darf nie hochgeladen werden.
