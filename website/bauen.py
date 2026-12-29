#!/usr/bin/env python3
"""Stellt den Ordner für die eigene Website zusammen: website/dist/

Die bestehende Pegelseite (index.html, GitHub Pages) bleibt unverändert. Dieses Skript macht
daraus eine Kopie für die Einbettung (embed.html):
  - ohne Kopfzeile und ohne Reiter, es zeigen sich Pegel (Stand, Diagramm) und Tiefenkarte,
  - ohne Fremdserver: Chart.js liegt in website/lib, die Wettervorhersage liegt als Datei
    data/prognose.json (wird hier von Open-Meteo geholt, nicht vom Browser der Besucher).

Aufruf:  python3 website/bauen.py
Danach den Inhalt von website/dist/ auf den Webspace kopieren (der Pi macht das per SFTP).
"""
import json
import re
import shutil
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "website"
DIST = WEB / "dist"
FORECAST = ("https://api.open-meteo.com/v1/forecast?latitude=52.53&longitude=8.35"
            "&daily=precipitation_sum,et0_fao_evapotranspiration&timezone=UTC&past_days=3&forecast_days=8")

SPEICHER_AUS = ('<script>(function(){var s={getItem:function(){return null},setItem:function(){},'
                'removeItem:function(){},clear:function(){},key:function(){return null},length:0};'
                'try{Object.defineProperty(window,"localStorage",{get:function(){return s},configurable:true})}catch(e){}'
                'try{Object.defineProperty(window,"sessionStorage",{get:function(){return s},configurable:true})}catch(e){}'
                '})();</script>\n')

SCHRIFTEN = "".join(
    f"  @font-face{{font-family:{name};font-weight:{gewicht};font-display:swap;src:url(/wp-content/astra-local-fonts/{datei}) format('woff2')}}\n"
    for name, gewicht, datei in (
        ("Lato", 400, "lato/S6uyw4BMUTPHjx4wXg.woff2"),
        ("Lato", 700, "lato/S6u9w4BMUTPHh6UVSwiPGQ.woff2"),
        ("Oswald", "400 700", "oswald/TK3IWkUHHAIjg75cFRf3bXL8LICs1_Fv40pKlN4NNSeSASz7FmlWHYg.woff2"),
    ))

EXTRA_CSS = """
  /* ---- Einbettung: nur Pegel und Karte, ohne Kopf und Reiter ---- */
  body{background:transparent;padding-bottom:0!important}
  .wrap{padding:8px;max-width:none}
  .tabs{display:none!important}
  .tabp[data-tab=karte][hidden]{display:block}
  .tabp[data-tab=regatten]{display:none!important}
  .kopf{background:none;color:var(--muted);padding:0 2px;margin-bottom:8px;border-radius:0}
  .kopf h1{display:none}
  .kopf .sub{color:var(--muted)}
  .tabp[data-tab=karte]{margin-top:14px}
  #boatDd{display:none!important}
  /* Vereinsseite schlank: keine doppelte Stand-Zeile (Fehlermeldungen bleiben), keine Regenzeile, keine Archiv-Angabe */
  .kopf{margin-bottom:0} .kopf .sub:not(:has(.err)){display:none}
  .kopf2 .wx2{display:none}
  .foot span+span{display:none}
  /* Regen und Verdunstung sind zugeklappt, bis der Besucher sie öffnet */
  .regenknopf{width:100%;margin-top:8px;padding:9px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--text);font:inherit;font-size:.92rem;cursor:pointer}
  .regenzu #rainbox,.regenzu #wbNote{display:none!important}
  .rechtl details{margin-top:6px} .rechtl summary{font-size:11.5px;padding:4px 10px}
  /* Aussehen wie die Vereinsseite: Lato/Oswald, Rot, Grau, fast eckig, immer hell.
     Die Schriften liegen auf derselben Domain (Theme); ohne sie greift die Ersatzschrift. */
  :root{--bg:transparent;--text:#444444;--line:#dddddd;color-scheme:light}
  body{font-family:Lato,system-ui,sans-serif;background:transparent}
  h2,.value,.kopf2 b.wbz,.rechtl summary,.seg button,.regenknopf,.tlbar .ctl,summary{font-family:Oswald,Lato,sans-serif}
  h2{font-weight:700} .value,.kopf2 .kz .value{font-weight:400}
  .card,.seg button,.seg button:first-child,.seg button:last-child,.controls select,.controls .ctl,.tlbar select,.tlbar .ctl,.tlheute,.einst .ctl,
  .regenknopf,details>summary,#seeMap,.tlbadge{border-radius:2px!important}
  .card{box-shadow:none}
  .seg button.active,.controls .ctl.active,.tlbar .ctl{background:#dd2323;border-color:#dd2323;color:#fff}
  .controls select.active{border-color:#dd2323;box-shadow:0 0 0 1px #dd2323}
  .regenknopf{color:#dd2323;border-color:#dd2323}
  input[type=range]{accent-color:#dd2323}
  .rechtl a{color:#dd2323}
  #seeMap [role=group]{border-radius:2px!important} #seeMap [aria-pressed="true"]{background:#dd2323!important}
  .rechtl{margin:18px 2px 4px;padding-top:10px;border-top:1px solid var(--line,#d0d7de);font-size:11.5px;line-height:1.5;color:var(--muted)}
  .rechtl b{color:inherit}
  .rechtl a{color:inherit}
  #veraltet{margin-top:6px;padding:8px 10px;border-radius:8px;background:#fff3cd;color:#664d03;font-weight:600;font-size:13px}
  /* Feste Kartenhöhe: im Rahmen darf nichts von der Fensterhöhe abhängen, sonst wächst der Rahmen endlos */
  html,body{overflow:hidden}
  #seeMap{height:560px!important;min-height:0!important}
  @media (max-width:700px){#seeMap{height:440px!important}}
"""


FUSS = """  <div class="rechtl">
    Quelle Wasserstand: NLWKN, <a href="https://www.pegelonline.nlwkn.niedersachsen.de" target="_blank" rel="noopener">www.pegelonline.nlwkn.niedersachsen.de</a>
    (ungepr&uuml;fte Rohdaten). Alle Angaben ohne Gew&auml;hr, <b>nicht zur Navigation</b>.
    <details><summary>Quellen und Hinweise</summary>
    <b>Quellen:</b> Wasserstand: NLWKN, <a href="https://www.pegelonline.nlwkn.niedersachsen.de" target="_blank" rel="noopener">www.pegelonline.nlwkn.niedersachsen.de</a>
    (aktuelle Rohwerte) und Landesdatenbank <a href="https://www.wasserdaten.niedersachsen.de" target="_blank" rel="noopener">www.wasserdaten.niedersachsen.de</a> (Tageswerte).
    Niederschlag: Deutscher Wetterdienst, Station Diepholz. Verdunstung und Wettervorhersage: <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo.com</a> (<a href="https://creativecommons.org/licenses/by/4.0/deed.de" target="_blank" rel="noopener">CC BY 4.0</a>), Daten weiterverarbeitet.
    Seetiefen: NLWKN, Echolot-Vermessung 2018/19. Gel&auml;nde: &copy; GeoBasis-DE/LGLN (<a href="https://creativecommons.org/licenses/by/4.0/deed.de" target="_blank" rel="noopener">CC BY 4.0</a>), Daten ge&auml;ndert.
    Geb&auml;ude, Stra&szlig;en und Gew&auml;sser: &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-Mitwirkende</a> (ODbL). Darstellung mit Chart.js und three.js (MIT).<br>
    <b>Hinweis:</b> Die Wasserst&auml;nde sind ungepr&uuml;fte Rohdaten und k&ouml;nnen Fehler und L&uuml;cken enthalten; Ausf&auml;lle der Datenbereitstellung sind m&ouml;glich.
    Die Tiefenkarte, die Tiefenangaben und die Aussagen &bdquo;tief genug&ldquo; sind Sch&auml;tzungen, Tonnen und Naturschutzgebiet sind nur ungef&auml;hr eingezeichnet.
    Alle Angaben erfolgen ohne Gew&auml;hr f&uuml;r Richtigkeit, Vollst&auml;ndigkeit und Aktualit&auml;t. Sie ersetzen weder das Lot noch Seekarte, Tonnen und Beschilderung vor Ort und sind
    <b>nicht zur Navigation</b> bestimmt. Eine Haftung f&uuml;r Sch&auml;den aus der Nutzung ist ausgeschlossen, soweit gesetzlich zul&auml;ssig.
    Betreiber: Seglervereinigung H&uuml;de e.V.
    </details>
  </div>
"""

VERALTET_STUNDEN = 3
VERALTET_JS = """
  let warn = $("veraltet");
  if(!warn){ warn = document.createElement("div"); warn.id = "veraltet"; warn.setAttribute("role","status"); $("sub").after(warn); }
  warn.hidden = Date.now() - lastP.t < %d*3600e3;
  warn.textContent = `Achtung: Die Anzeige ist nicht aktuell. Letzter Messwert: ${fmtDT.format(lastP.t)}.`;""" % VERALTET_STUNDEN


def ersetzen(text: str, alt: str, neu: str) -> str:
    if text.count(alt) != 1:
        sys.exit(f"Fehler: Stelle nicht eindeutig gefunden (index.html geändert?): {alt[:70]}")
    return text.replace(alt, neu)


def seite_bauen() -> str:
    s = (ROOT / "index.html").read_text(encoding="utf-8").replace("\r\n", "\n")
    s = ersetzen(s, '<script src="https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js"></script>',
                 '<script src="lib/chart.umd.min.js"></script>')
    s = ersetzen(s, '<script src="https://cdn.jsdelivr.net/npm/chartjs-adapter-date-fns@3.0.0/dist/chartjs-adapter-date-fns.bundle.min.js"></script>',
                 '<script src="lib/chartjs-adapter-date-fns.bundle.min.js"></script>')
    s = re.sub(r'const url = "https://api\.open-meteo\.com/[^"]+";', 'const url = "data/prognose.json";', s)
    if "api.open-meteo.com" in s:
        sys.exit("Fehler: Open-Meteo-Adresse konnte nicht ersetzt werden")
    # App-Symbole und Manifest werden für die Einbettung nicht gebraucht
    s = re.sub(r'<link rel="(manifest|icon|apple-touch-icon)"[^>]*>\n', "", s)
    # Regatten werden auf der Website nicht angezeigt: Datei wird gar nicht erst geladen (Schalter und Balken entfallen)
    s = ersetzen(s, 'const r = await fetch(REG_URL,{cache:"no-store"});', "const r = {ok:false};")
    # Tiefgangslinien im Diagramm entfallen (die Bootsauswahl bei der Karte bleibt): gemerkte Auswahl ignorieren
    s = ersetzen(s, 'JSON.parse(localStorage.getItem("boatSel")||"[]")', "[]")
    # Sichtbarer Hinweis, wenn der letzte Messwert alt ist (z. B. Pi oder Upload ausgefallen)
    s = ersetzen(s, 'Messintervall 15 min · Stand ${fmtDT.format(lastP.t)}`;',
                 'Messintervall 15 min · Stand ${fmtDT.format(lastP.t)}`;' + VERALTET_JS)
    s = ersetzen(s, '  </div>\n</div>\n\n<script src="lib/chart.umd.min.js">', '  </div>\n' + FUSS + '</div>\n\n<script src="lib/chart.umd.min.js">')
    # Quellen und Lizenzen stehen gesammelt im Block unter der Seite: in der Karten-Info nicht doppelt
    s = ersetzen(s, 'Tiefenvermessung per Echolot 2018/19, aus den veröffentlichten Karten abgelesen und geglättet. Am Ufer ist die Tiefe nur geschätzt. <b>Nicht zur Navigation.</b><br>',
                 'Tiefenvermessung per Echolot 2018/19, aus den veröffentlichten Karten abgelesen und geglättet. Am Ufer ist die Tiefe nur geschätzt.<br>')
    s = re.sub(r'Maßgeblich sind die Tonnen auf dem Wasser\.<br>\n\s*Gelände: [^\n]*</div>', 'Maßgeblich sind die Tonnen auf dem Wasser.</div>', s, count=1)
    if "GeoBasis-DE/LGLN" in s.split('<div class="rechtl">')[0]:
        sys.exit("Fehler: doppelte Lizenzzeile in der Karten-Info konnte nicht entfernt werden")
    s = ersetzen(s, '<details class="info"><summary>Info und Quellen</summary>\n    <div class="note">Verschieben', '<details class="info"><summary>Info zur Karte</summary>\n    <div class="note">Verschieben')
    # Regenfeld hinter einem Knopf. Solange es zu ist, trägt das Pegeldiagramm selbst die Datumsbeschriftung.
    s = ersetzen(s, '<div class="rainbox" id="rainbox">',
                 '<button type="button" class="regenknopf" aria-expanded="false" onclick="var z=this.parentNode.classList.toggle(\'regenzu\');'
                 'this.setAttribute(\'aria-expanded\',String(!z));this.textContent=z?\'Regen und Verdunstung anzeigen\':\'Regen und Verdunstung ausblenden\';render()">'
                 'Regen und Verdunstung anzeigen</button>\n    <div class="rainbox" id="rainbox">')
    s = ersetzen(s, "const showRain = rainOn && rain.length>0;", 'const showRain = rainOn && rain.length>0 && !document.querySelector(".regenzu");')
    s = re.sub(r'<div class="card">(\n    <!-- Bedienleiste)', r'<div class="card regenzu">\1', s, count=1)
    if 'class="card regenzu"' not in s:
        sys.exit("Fehler: Diagrammkarte nicht gefunden (index.html geändert?)")
    # Die Vereinsseite ist immer hell: die dunkle Farbgebung der App entfällt
    s, n = re.subn(r"  @media \(prefers-color-scheme: dark\)\{\n    :root\{.*?\}\n  \}\n", "", s, count=1, flags=re.S)
    if n != 1:
        sys.exit("Fehler: dunkle Farbgebung nicht gefunden (index.html geändert?)")
    s = ersetzen(s, "</style>\n</head>", SCHRIFTEN + EXTRA_CSS + "</style>\n</head>")
    # Datenschutz: nichts im Browser des Besuchers speichern (kein localStorage), Einstellungen gelten nur für den Besuch
    s = ersetzen(s, "<style>", SPEICHER_AUS + "<style>")
    return s


def prognose_holen():
    ziel = DIST / "data" / "prognose.json"
    try:
        req = urllib.request.Request(FORECAST, headers={"User-Agent": "pegel-website/1.0"})
        with urllib.request.urlopen(req, timeout=30) as r:
            j = json.load(r)
        if not j.get("daily", {}).get("time"):
            raise ValueError("leere Antwort")
        ziel.write_text(json.dumps({"daily": j["daily"]}), encoding="utf-8")
        print("Prognose: ok")
    except Exception as e:
        print(f"Hinweis: Prognose nicht aktualisiert ({e})", file=sys.stderr)


def main():
    alt = DIST / "data" / "prognose.json"
    behalten = alt.read_bytes() if alt.exists() else None      # alte Prognose bleibt, falls der Abruf scheitert
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir(parents=True)
    (DIST / "embed.html").write_text(seite_bauen(), encoding="utf-8")
    shutil.copytree(WEB / "lib", DIST / "lib")
    shutil.copytree(ROOT / "karte", DIST / "karte")
    shutil.copytree(ROOT / "data", DIST / "data", ignore=shutil.ignore_patterns("regatten.json"))
    if behalten:
        (DIST / "data" / "prognose.json").write_bytes(behalten)
    prognose_holen()
    n = sum(1 for p in DIST.rglob("*") if p.is_file())
    print(f"Fertig: {DIST} ({n} Dateien)")


if __name__ == "__main__":
    main()
