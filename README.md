# OpenWeb – selbst gehostete Link-in-Bio-Seite

OpenWeb bündelt Links, Profil und den aktuell laufenden Song auf einer öffentlichen Seite. Unter `/admin` verwaltest du Inhalte, Zugriffsrechte, Statistiken und Sicherungen. Die Besucherseiten sind auf Deutsch und Englisch verfügbar, der Adminbereich auf Deutsch.

**Stand v4.3.0** · [Installation](#installation) · [Musik einrichten](#musik-einrichten) · [S3-Backups](#verschlüsselte-backups-in-s3) · [Updates](#updates) · [Changelog](public/changelog.html)

Neu in 4.3 ist der optionale Post-Quantum-Schutz für S3-Backups. Wenn du bereits S3 verwendest, bleibt dein bisheriges Format aktiv, bis du einen öffentlichen ML-KEM-Schlüssel hinterlegst und den Zusatzschutz einschaltest. Lokale JSON-Dateien bleiben unverschlüsselt.

## Funktionen

Unter **Admin → Profil → Status und Layout** kannst du saisonale Effekte mit Vorschau und drei Intensitätsstufen wählen. Die Automatik wechselt nach Berliner Zeit zwischen Schnee, Blüten, Glühwürmchen und Herbstlaub. Vorrang haben Feuerwerk (31. Dezember bis 2. Januar), Karneval (Weiberfastnacht bis zum Dienstag vor Aschermittwoch), Ostern (Karfreitag bis Ostermontag), Halloween (25. bis 31. Oktober) und Weihnachten (1. bis 26. Dezember). Bei reduzierter Bewegung oder erzwungenen Systemfarben bleiben die Effekte ausgeblendet.

**Wetter** lässt sich unter **Admin → Profil → Wetter** einrichten. Suche nach Ortsname oder Postleitzahl und wähle den passenden Treffer. Die [Ortssuche über Open-Meteo](https://open-meteo.com/en/docs/geocoding-api) benötigt keinen Schlüssel. Wähle den Wetterdienst, prüfe die Verbindung und speichere mit Passkey oder Passwort. Ohne Änderung gilt weiter Oberursel (TS). Die Standzeit folgt der Zeitzone des Wetterorts. Ortsname und Koordinaten bleiben im Adminbereich.

- **Deutscher Wetterdienst** liefert über [Bright Sky](https://brightsky.dev/) Stationsmessungen ohne API-Key. OpenWeb berücksichtigt Stationen im Umkreis von 30 km und bevorzugt bei bekannter Ortshöhe Stationen mit höchstens 150 m Höhenunterschied. Die Temperatur kann von einer anderen Station stammen als die Wetterlage. Fehlen aktuelle Messungen, meldet der Test das und du kannst einen anderen Dienst wählen.
- **Open-Meteo** funktioniert ohne Anmeldung oder API-Key für [nicht kommerzielle Nutzung](https://open-meteo.com/en/pricing). Die [Wetterdaten](https://open-meteo.com/) stehen unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). OpenWeb stellt Wettercodes mit Symbolen und übersetzten Kurztexten dar.
- **OpenWeatherMap** verwendet deinen [API-Key](https://home.openweathermap.org/api_keys) für die [Current Weather API](https://openweathermap.org/api/current). Ein leeres Feld behält den gespeicherten Schlüssel. Er bleibt beim Wechsel zu Open-Meteo verschlüsselt gespeichert und wird nur für OpenWeatherMap verwendet. Zum Löschen wähle OpenWeatherMap und „API-Key entfernen“.

**Wetterdienste vergleichen** zeigt Temperaturen mit einer Nachkommastelle und der jeweiligen Standzeit. Beim DWD siehst du zusätzlich die Temperaturstation, ihre Entfernung und, falls bekannt, ihre Höhe. Ohne OpenWeatherMap-Key werden nur die beiden schlüssellosen Dienste abgefragt. Klicke beim gewünschten Dienst auf **Auswählen** und dann auf **Wetter speichern**. Für die Profilseite kannst du auf ganze Grad runden oder eine Nachkommastelle anzeigen.

Bestehende Einstellungen bleiben beim Update erhalten. Das sichtbare Profil lädt das Wetter zur vollen und halben Stunde automatisch nach. Beim Wechsel zurück in den Tab holt es fällige Abrufe nach. Die Uhrzeit zeigt den letzten erfolgreichen Abruf am Wetterstandort. Wenn du mit der Maus darüberfährst, siehst du die Uhrzeit der Wetterdaten. Der Profiltext und der Besucherstandort haben darauf keinen Einfluss. In der Fußzeile steht die Quelle der angezeigten Wetterdaten.

Unter **Admin → Profil → Profilangaben und Geburtstag** kannst du Pronomen, Ort, Beziehungsstatus und Beruf mit Symbolen ergänzen. Alter und Countdown sind getrennt schaltbar. Wer beide Angaben sieht, kann das Geburtsdatum ableiten. Die Berechnung folgt der Berliner Zeit. Geburtstage am 29. Februar zählen in normalen Jahren am 28. Februar.

Die Admin-Anmeldung gilt höchstens 24 Stunden ab Login, auch bei laufender Nutzung. Für Sicherheitsänderungen bestätigst du jede Aktion mit deinem aktuellen Passwort oder einem registrierten Passkey mit PIN oder Biometrie.

| Admin-Bereich | Was du dort einstellen oder prüfen kannst |
| --- | --- |
| Profil | Profilbild, Bio, Status, Instagram-Abgleich für Business- und Creator-Konten, Link-Vorschau für Messenger, Tag- und Nachtwechsel nach Besucherzeit, eigenes Hintergrundbild, saisonale Effekte und Bento-Layout |
| Links | Bildkacheln, Dashboard-Icons, Kurzlinks, QR-Codes, Zeitpläne, Ablaufdatum, Passwortschutz und Links nur für angemeldete Admins |
| Musik | Music Assistant, Spotify und Navidrome/Subsonic, Coverfarben, Fortschrittsanzeige, letzte fünf Titel, Musikwünsche und Privatmodus |
| Statistik | Klicks der letzten 7, 30 oder 90 Tage, Geräte, Browser, Länder, UTM-Parameter, CSV-Export und Musikjahr mit Hörtagen, Wiedergaben und Top-Titeln |
| Daten | Kategorien, JSON-Import und -Export, Linktree-CSV-Import, lokale Backups, S3-Kopien und separate Sicherung des Anwendungsschlüssels |
| Monitor | CPU, Arbeitsspeicher, Antwortzeiten, HTTP-Fehler, Datenbankverbindungen, Musikdienste und die letzten 50 Discord-Versandversuche |
| Einstellungen | TOTP, WebAuthn/Passkeys, Bot-Schutz, Wartungsmodus, Impressum, Datenschutz, SMTP-Kontaktformular und Benachrichtigungen per E-Mail oder Webhook |
| API und Audit-Log | API-Schlüssel verwalten und wichtige Admin-Aktionen nachverfolgen |

Du kannst zwischen Dunkel, Midnight, Sunset und Hell wählen. Du legst das Standarddesign fest und kannst Gästen die freie Auswahl erlauben. Für Adminbereich und Login lässt sich das Design separat wählen.

Im Link-Editor kannst du **Affiliate-/Sponsoring-Link** anhaken. Diese Links stehen auf dem Profil vor allen Kategorien und sind farbig hervorgehoben. Vor dem Öffnen erscheint ein Hinweis auf die Provision ohne Mehrkosten. Nur wenn Besucher fortfahren und gegebenenfalls das Passwort eingeben, zählt der Klick. Die Sichtbarkeitsregeln gelten weiterhin. Entfernst du den Haken, erscheint der Link wieder in seiner ursprünglichen Kategorie.

Gelöschte Links und Kategorien kannst du 30 Tage lang im Papierkorb unter **Links** wiederherstellen. Die optionale Linkprüfung kontrolliert öffentliche Webziele alle sechs Stunden und warnt nach zwei aufeinanderfolgenden Fehlern. Das Kontaktformular verschickt Nachrichten per SMTP und speichert sie nicht in OpenWeb.

## Musik einrichten

1. Öffne **Admin → Musik** und starte den Assistenten für die gewünschte Quelle. Mehrere Quellen können gleichzeitig aktiv sein.
2. Wähle bei Music Assistant den Benutzer und weise ihm in Music Assistant die gewünschten Player zu. Bei leerem Player-Filter zeigt OpenWeb aus Datenschutzgründen keine Wiedergabe dieser Quelle an.
3. Starte einen Titel und klicke bei Music Assistant auf **Verbindung prüfen**. Falls nach einem Update ein Player fehlt, prüfe die Zuordnung und die Sichtbarkeit für den Benutzer des API-Tokens.
4. Aktiviere bei Bedarf unter **Einstellungen → Benachrichtigungen** den Discord-Webhook. Der Live-Modus aktualisiert eine gemeinsame Nachricht und kann die letzten fünf Titel ergänzen.

**Quellenwahl.** Laufende Wiedergabe hat Vorrang vor pausierter. Bei gleichem Zustand gilt die Reihenfolge Music Assistant → Spotify → Navidrome. Die Startseite, der Verlauf und Discord verwenden dieselbe Auswahl. Der Server prüft Discord alle zehn Sekunden und führt den Musikverlauf alle 15 Sekunden fort, auch wenn niemand die Seite geöffnet hat.

**Privatsphäre.** Der Privatmodus pausiert die öffentliche Musikanzeige, neue Verlaufseinträge, Musikwünsche und Discord-Musikmeldungen. Frühere Einträge und bereits gesendete Nachrichten bleiben erhalten. Nur der Admin kann Musikwünsche einsehen und annehmen oder ablehnen. Die Annahme startet keine Wiedergabe. Musikwünsche und Versandprotokolle werden nach 30 Tagen gelöscht.

## Voraussetzungen

- **Laufzeit** – Node.js 26.x und npm werden empfohlen. Die Paketvorgabe lautet `^20.19.0 || >=22.12.0`. Der optionale Post-Quantum-Schutz benötigt auf Server und Wiederherstellungsrechner Node.js ab 24.7 mit ML-KEM-Unterstützung.
- **Datenbank** – PostgreSQL 16, lokal oder über eine bestehende Verbindung.
- **Produktivbetrieb** – Linux mit Bash, Git, systemd und nginx. Verwende eine öffentliche Domain mit HTTPS. Docker Compose ist eine Alternative.
- **Anwendung** – Express 4 und ein Frontend aus HTML, CSS und JavaScript ohne Build-Schritt.

Die [Deployment-Anleitung](DEPLOYMENT.md#nodejs-26-auf-debianubuntu-installieren) beschreibt die Einrichtung von Node.js 26 unter Debian und Ubuntu.

## Installation

### Empfohlen: Linux-Installation mit `install.sh`

Das Installationsskript richtet OpenWeb direkt auf einem Linux-Server ein. Es kann eine PostgreSQL-Datenbank in Docker Compose verwenden oder sich mit einer bestehenden PostgreSQL-URL verbinden. Bei Ausführung als root können außerdem ein systemd-Dienst, nginx und optional ein Let's-Encrypt-Zertifikat eingerichtet werden.

```bash
git clone https://github.com/DerMinecrafter2020/linktree.git openweb
cd openweb
sudo env PATH="/opt/node26/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" bash install.sh
```

Folge den Fragen zu Datenbank, Admin-Konto, Domain und optionaler Navidrome-Integration. Das Skript generiert Session- und Verschlüsselungsschlüssel und führt die Migrationen sowie das initiale Seeding aus. Die `.env` wird mit restriktiven Dateirechten angelegt.

Bei der systemd-Installation liegt die Konfiguration in `/var/lib/openweb/.env`. Der Dienstbenutzer `openweb` schreibt lokale Sicherungen nach `/var/lib/openweb/backups`. Der Programmcode gehört `root`.

Öffne nach der Installation `/login` und anschließend `/admin`. Unter `/health` meldet OpenWeb im Normalbetrieb `healthy`, wenn die Datenbank erreichbar ist. Mit diesen Befehlen prüfst du den Dienst, startest ihn neu oder verfolgst das Protokoll.

```bash
sudo systemctl status openweb
sudo systemctl restart openweb
sudo journalctl -u openweb -n 100 -f
```

Weitere Verwaltungsbefehle:

```bash
NODE26_PATH="/opt/node26/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
sudo env PATH="$NODE26_PATH" bash install.sh change-password    # Admin-Passwort ändern
sudo env PATH="$NODE26_PATH" bash install.sh change-navidrome   # Navidrome-Zugangsdaten ändern
sudo bash install.sh logs                                     # systemd-Logs live anzeigen
```

### Alternative: Docker Compose

**Lokale Backups in Docker:** Die mitgelieferte Compose-Datei bindet nur für PostgreSQL ein dauerhaftes Volume ein. Wenn du lokale JSON-Sicherungen behalten möchtest, binde für den Dienst `app` ein beschreibbares Volume ein und setze `BACKUP_DIR` auf dessen Pfad im Container. Sonst gehen diese Dateien beim Ersetzen des Containers verloren.

Docker Compose ist als alternative Betriebsart vorhanden, aber nicht der empfohlene Produktivweg. **Nicht mit den Platzhaltern aus `.env.example` starten.** Compose bindet App und PostgreSQL standardmäßig nur an `127.0.0.1`.

```bash
git clone https://github.com/DerMinecrafter2020/linktree.git openweb
cd openweb
cp .env.example .env
```

Vor dem Start in `.env` mindestens `POSTGRES_PASSWORD`, `SESSION_SECRET`, `NAVIDROME_ENCRYPTION_KEY`, `ADMIN_EMAIL` und `ADMIN_PASSWORD` setzen. `SESSION_SECRET` und `NAVIDROME_ENCRYPTION_KEY` müssen jeweils 64 Hex-Zeichen (32 Byte) enthalten; Schlüssel lassen sich z. B. mit `openssl rand -hex 32` erzeugen. `ADMIN_PASSWORD` wird nur für das initiale Seeding benötigt.

Die Datenbank vorbereiten und den Admin anlegen:

```bash
docker compose build --pull app
docker compose up -d postgres
docker compose run --rm app npm run db:migrate
docker compose run --rm app npm run db:seed
```

Danach `ADMIN_PASSWORD` und ein eventuell verwendetes `NAVIDROME_PASSWORD` aus der Host-`.env` entfernen und die App starten:

```bash
docker compose up -d app
docker compose logs -f app
```

**Wichtig:** Für Compose die Datenbank vor dem App-Start über die Befehle oben migrieren und seeden. Der Web-Setup-Assistent schreibt seine `.env` innerhalb des Containers; diese Datei ist nicht dauerhaft. Ein vollständiges Host-`.env` und das manuelle Seeding vermeiden außerdem, dass ein im Container erzeugter Verschlüsselungsschlüssel nach dem Neustart von Compose-Werten abweicht.

### Manuelle Installation / Entwicklung

1. PostgreSQL bereitstellen und `DATABASE_URL` in `.env` konfigurieren. `.env.example` kann als Vorlage dienen.
2. `SESSION_SECRET` und `NAVIDROME_ENCRYPTION_KEY` durch gültige, zufällige 64-stellige Hex-Schlüssel ersetzen.
3. Abhängigkeiten und Datenbankschema einrichten:

   ```bash
   npm ci
   npm run db:migrate
   npm run db:seed
   ```

   Lege vor dem Seeding `ADMIN_EMAIL` und `ADMIN_PASSWORD` (mindestens 8 Zeichen) fest. Entferne danach `ADMIN_PASSWORD` und gegebenenfalls `NAVIDROME_PASSWORD` aus der Konfiguration.

4. Starten:

   ```bash
   npm start
   ```

   Für lokale Entwicklung über unverschlüsseltes HTTP `NODE_ENV=development` setzen. Im Produktionsmodus ist das Session-Cookie auf HTTPS beschränkt.

Wenn noch keine Datenbank konfiguriert ist oder noch kein aktiver Admin existiert, startet OpenWeb im Setup-Modus. Den Setup-Assistenten nur aus einem vertrauenswürdigen Netzwerk aufrufen und nicht öffentlich erreichbar lassen. Nach erfolgreichem Setup beendet sich der Prozess; bei manuellem Start erneut `npm start` ausführen. Eine konfigurierte, aber nicht erreichbare Datenbank führt absichtlich **nicht** in den öffentlichen Setup-Modus.

### Entwicklung und Tests

Mit `npm run dev` startet der [Watch-Modus von Node.js](https://nodejs.org/api/cli.html#--watch) den Server neu, wenn sich `server.js` oder ein geladenes Modul ändert. Bei Änderungen an statischen Dateien unter `public/` lade die Seite im Browser neu.

`npm test` führt die Tests ohne laufende Datenbank und ohne externe Dienste aus. Für die vollständigen Post-Quantum-Tests brauchst du eine Node.js-Version mit ML-KEM-Unterstützung.

## Verschlüsselte Backups in S3

| Sicherung | Speicherort | Zur Wiederherstellung erforderlich |
| --- | --- | --- |
| Lokales JSON | Backup-Verzeichnis, eine Datei je UTC-Kalendertag | Leserechte auf die unverschlüsselte Datei |
| S3 mit AES-256-GCM | Eigenes Objekt je Sicherung, Endung `.enc.json` | Ursprünglicher Anwendungsschlüssel |
| S3 mit zusätzlichem ML-KEM-768 | Eigenes Objekt je Sicherung, Endung `.pq.enc.json` | Ursprünglicher Anwendungsschlüssel und passender privater ML-KEM-Schlüssel |

### S3 einrichten

1. Sichere zuerst unter **Daten → Verschlüsselungsschlüssel sichern** den Anwendungsschlüssel. Bewahre die Schlüsseldatei und ihre Passphrase getrennt vom Bucket auf.
2. Lege einen privaten Bucket an. Gib einem eigenen Zugang nur [Schreibrecht für Objekte](https://docs.aws.amazon.com/AmazonS3/latest/API/API_PutObject.html) im vorgesehenen Ordner, beispielsweise `s3:PutObject` auf `arn:aws:s3:::mein-bucket/openweb/*`. Lege die Aufbewahrungsdauer direkt beim Anbieter fest.
3. Öffne **Daten → S3-Backups**. Trage Bucket, Region, Ordner, Access Key ID und Secret Access Key ein. Lass bei Amazon S3 den Endpunkt leer. Nutze bei anderen Anbietern deren HTTPS-Endpunkt ohne Bucket oder Pfad, zum Beispiel `https://s3.example.org:9000`. Aktiviere bei Bedarf Path-Style. Beide Schlüssel werden zusammen verschlüsselt in der Datenbank gespeichert.
4. Speichere zunächst mit deaktiviertem Upload und bestätige mit Passkey oder Admin-Passwort. **Schreibzugriff testen** legt im Zielordner die Datei `openweb-write-test.json` an oder ersetzt sie. Der Test enthält keine Profildaten.
5. Aktiviere die S3-Kopie, speichere erneut und klicke auf **Jetzt Backup erstellen**. Bei unverändertem Endpunkt bleiben beide Schlüsselfelder leer. Prüfe den letzten Upload im Formular.

OpenWeb legt für jedes neue Backup beim Start, um 03:00 Uhr und beim manuellen Sichern eine eigene Datei mit Zeitstempel und zufälliger ID an. Vorhandene lokale Backups werden nicht nachträglich hochgeladen. Bei einem Fehler bleibt die lokale JSON-Datei erhalten. Der Upload wird bei vorübergehenden Fehlern bis zu dreimal versucht. Danach greifen die eingerichteten Backup-Warnungen. Das Entfernen der Verbindung löscht nur die Einstellungen in OpenWeb.

### Optionaler Post-Quantum-Schutz für neue S3-Kopien

Für diese Option brauchen Server und Wiederherstellungsrechner [Node.js mit ML-KEM-Unterstützung ab 24.7](https://nodejs.org/api/crypto.html#cryptoencapsulatekey-callback). Empfohlen ist Node.js 26. Auf älteren Laufzeiten bleibt das bisherige Format verfügbar. Ein bereits aktivierter Post-Quantum-Schutz blockiert bei fehlender Unterstützung den Upload und löst die konfigurierte Backup-Warnung aus.

1. Sichere den OpenWeb-Anwendungsschlüssel wie unten beschrieben. Er bleibt für beide Formate erforderlich.
2. Führe auf einem vertrauenswürdigen **Offline-Rechner** im Projektordner `node scripts/generate-backup-key.js ../openweb-keys` aus. Wähle einen neuen Ordner auf einem verschlüsselten Datenträger außerhalb des Projekts. Das Skript benötigt weder Zugangsdaten noch eine Datenbank.
3. Die private Datei `openweb-private.pem` ist **ohne eigene Passphrase** gespeichert. Halte sie offline, zugriffsgeschützt und redundant gesichert. Nur `openweb-public.pem` geht an den Server.
4. Aktiviere unter **Daten → S3-Backups** die Option für ML-KEM-768. Wähle die öffentliche Datei, speichere und vergleiche den angezeigten SHA-256-Fingerabdruck mit der Ausgabe des Skripts. Erstelle ein manuelles Backup und teste die Wiederherstellung offline. Der Schreibtest allein prüft nur das Ziel.

OpenWeb verschlüsselt die S3-Kopie zunächst wie bisher mit dem Anwendungsschlüssel. Für jede neue Datei erzeugt [ML-KEM-768 nach FIPS 203](https://csrc.nist.gov/pubs/fips/203/final) ein gemeinsames Geheimnis für eine zweite AES-256-GCM-Schicht. Der private Schlüssel wird beim Sichern nicht benötigt. Die lokale JSON-Datei, bestehende Objekte, Datenbank und TLS-Verbindungen bleiben unverändert.

Lade eine Datei mit der Endung `.pq.enc.json` aus dem Bucket herunter und stelle auf dem Offline-Rechner den ursprünglichen Anwendungsschlüssel bereit. Das Entschlüsselungsskript liest ihn wie OpenWeb aus der Umgebung oder der lokalen Konfiguration. Verwende dann im Projektordner den Befehl

```bash
node scripts/decrypt-backup.js kopie.pq.enc.json wiederherstellung.json ../openweb-keys/openweb-private.pem
```

**Bei Verlust eines der beiden Schlüssel ist diese Kopie nicht wiederherstellbar.** Bewahre beim Schlüsselwechsel alle früheren privaten Schlüssel auf, solange zugehörige Backups existieren. Das Feld `id` der S3-Datei entspricht dem öffentlichen Fingerabdruck. Ein Wechsel oder das Deaktivieren gilt nur für neue Kopien.

### Wiederherstellung aus S3 ohne Zusatzschutz

Lade die gewünschte `.enc.json`-Datei über den Anbieter herunter. Führe im Projektverzeichnis mit dem ursprünglichen `NAVIDROME_ENCRYPTION_KEY` den folgenden Befehl aus. Bei einer systemd-Installation muss der Dienstbenutzer die Eingabedatei lesen und die Zieldatei neu anlegen können.

```bash
sudo -u openweb env OPENWEB_DATA_DIR=/var/lib/openweb node scripts/decrypt-backup.js /var/lib/openweb/kopie.enc.json /var/lib/openweb/wiederherstellung.json
```

Bei einer lokalen Installation genügt `node scripts/decrypt-backup.js kopie.enc.json wiederherstellung.json`. Vorhandene Zieldateien bleiben unverändert. Schütze die entschlüsselte Datei, sie kann private Links, Passwort-Hashes und eine Webhook-Adresse enthalten. Der JSON-Import unter **Daten** ersetzt Profil- und Linkdaten. Sichere vorher den aktuellen Stand. Die S3-Kopie umfasst denselben Ausschnitt wie das lokale JSON-Backup. Für eine vollständige Wiederherstellung der Installation ist zusätzlich eine PostgreSQL-Sicherung nötig.

## Zugangsdaten und Schlüssel-Backup

Navidrome-Benutzername und -Passwort, Music-Assistant-Token, Spotify-Client-Secret und -Anmeldung, Instagram-App-Secret und -Zugriff sowie das SMTP-Passwort werden mit AES-256-GCM verschlüsselt in PostgreSQL gespeichert. `NAVIDROME_ENCRYPTION_KEY` muss dauerhaft gesichert und unverändert erhalten bleiben; ohne passenden Schlüssel sind die bestehenden Zugangsdaten nicht entschlüsselbar.

Im Admin-Panel unter **Daten → Verschlüsselungsschlüssel sichern** eine Backup-Datei erstellen. Dafür wird eine eigene Wiederherstellungs-Passphrase mit mindestens 16 Zeichen festgelegt. **Backup-Datei und Passphrase getrennt und außerhalb des Servers aufbewahren.** Die regulären JSON-Backups enthalten den Verschlüsselungsschlüssel absichtlich nicht.

Wenn die App noch läuft, den Schlüssel im selben Admin-Bereich mit der Backup-Datei, der Wiederherstellungs-Passphrase und einer Bestätigung per Passkey oder Admin-Passwort wiederherstellen. Wenn OpenWeb wegen eines fehlenden oder ungültigen Schlüssels nicht startet, im Projektverzeichnis ausführen:

```bash
node scripts/restore-encryption-key.js /pfad/zum/openweb-encryption-key-backup.json
```

Das Wiederherstellungspasswort wird verdeckt abgefragt; anschließend den Dienst neu starten. Wird der Schlüssel über eine externe Umgebungsvariablen-Verwaltung bereitgestellt, dort ebenfalls den wiederhergestellten Wert eintragen.

## Einstellungen und Datenhaltung

| Variable | Zweck |
|---|---|
| `DATABASE_URL` | PostgreSQL-Verbindungs-URL, alternativ `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` und `DB_PASSWORD` |
| `APP_URL`, `PUBLIC_DOMAIN` | Öffentliche Basis-URL mit HTTPS und Domain für OAuth, Passkeys und öffentliche Links |
| `HOST`, `PORT` | Bind-Adresse und Port des Servers, hinter lokalem nginx typischerweise `127.0.0.1` und `3000` |
| `OPENWEB_DATA_DIR` | Ordner für Konfiguration, Statusdatei und lokale Backups, bei systemd `/var/lib/openweb` |
| `SESSION_SECRET` | Zufälliger 64-Hex-Wert zum Signieren der Sessions |
| `NAVIDROME_ENCRYPTION_KEY` | Anwendungsschlüssel mit 64 Hex-Zeichen für Dienstzugänge einschließlich S3 und beide S3-Backupformate |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Initiales Admin-Seeding; `ADMIN_PASSWORD` anschließend entfernen |
| `ADMIN_IP_ALLOWLIST` | Optionale Liste erlaubter Admin-IPv4-Adressen/CIDR-Netze |
| `TRUST_PROXY` | Anzahl vertrauenswürdiger Reverse-Proxys; ohne Proxy auf `0` setzen |
| `DATA_RETENTION_DAYS` | Aufbewahrung von Klickstatistiken (Standard: 365 Tage) |
| `BACKUP_DIR` | Optionales abweichendes Ziel für lokale JSON-Dateien. Standard ist `backups` im Daten- oder Projektordner. |

Datenbankmigrationen laufen beim Serverstart. OpenWeb erstellt beim Start und täglich um 03:00 Uhr eine Sicherung. Unter **Daten** kannst du lokale Dateien herunterladen oder eine Sicherung manuell auslösen. Weitere Sicherungen am selben UTC-Tag ersetzen die lokale Tagesdatei. In S3 bleibt jede Kopie separat erhalten.

Die tägliche Wartung löscht abgelaufene Sitzungen, alte Klickdaten und Monitor-Messpunkte älter als 30 Tage. Die Monitor-Gesamtsummen bleiben erhalten. Für lokale Backup-Dateien gibt es keine automatische Löschfrist.

Die automatischen JSON-Backups sichern Profil-, Link-, Kategorie- und ausgewählte Admin-Daten; sie sind keine vollständige PostgreSQL- oder Server-Sicherung. Dateien im Backup-Verzeichnis werden mit restriktiven Dateirechten angelegt.

## Updates

Für die empfohlene Linux-Installation:

```bash
sudo bash install.sh update
```

Das Skript holt den neuesten Code, installiert die in `package-lock.json` festgeschriebenen Produktionsabhängigkeiten, führt Migrationen aus, setzt Dateirechte und bietet einen Dienstneustart an.

Bei Docker Compose:

```bash
git pull --ff-only
docker compose build app
docker compose run --rm app npm run db:migrate
docker compose up -d app
```

## Weitere Informationen

- Öffentliche API-Dokumentation: `/api-docs`
- Änderungen: `/changelog.html`
- Lizenz: MIT
