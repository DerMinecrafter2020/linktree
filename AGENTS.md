# AGENTS.md — Leitfaden für KI-Agenten & Entwickler

Diese Datei beschreibt Aufbau, Regeln und Arbeitsabläufe von **OpenWeb**. Sie richtet sich an
KI-Coding-Agenten (Claude Code, Codex, Cursor, Copilot …) und an Menschen, die am Projekt arbeiten.
**Vor jeder Änderung lesen und die Regeln unten einhalten.**

---

## 1. Projektüberblick

OpenWeb ist eine selbst gehostete **Link-in-Bio-Seite** (à la Linktree) im **Material-3-Design** (dunkel, dazu
wählbare Themes wie Hell, Midnight und Sunset) mit
Admin-Oberfläche, Klick-Statistiken und Musik-Integration („Now Playing“ über Navidrome/Subsonic
, Music Assistant oder Spotify, inkl. Discord-Webhook und Musik-Verlauf) sowie optionalem
Profilabgleich mit Instagram.

| Bereich   | Technik |
|-----------|---------|
| Backend   | Node.js 26 (Zielversion; Mindestversion 20.19 bzw. 22.12 wegen otplib 13), Docker: `node:26-alpine`, Express 4 |
| Datenbank | PostgreSQL 16, Treiber `pg` (nur parametrisierte Queries) |
| Sessions  | `express-session` + `connect-pg-simple` (Tabelle `user_sessions`) |
| Auth      | E-Mail + Passwort (bcrypt, 12 Runden), 2FA per TOTP (`otplib` v13) und WebAuthn/Passkeys (`@simplewebauthn/server` v13, Browser-Bundle v9.0.1 per CDN mit SRI) |
| Frontend  | Vanilla HTML/CSS/JS, **keine Frameworks, kein Build-Schritt** |
| Sicherheit| `helmet` (CSP), `express-rate-limit`, eigene Validatoren, AES-256-GCM für gespeicherte Secrets |

Autor: Cornelius Ahner · Lizenz: MIT · Sprache der UI, Kommentare und Doku: **Deutsch**; die
Besucherseiten gibt es zusätzlich auf **Englisch** (siehe „Sprachen“ in Abschnitt 5).

**Produktivbetrieb:** Linux-Server, eingerichtet mit `install.sh` → **systemd-Service `openweb`**
(`User=openweb`, `npm start`) hinter **nginx** (TLS via certbot). Updates ausschließlich mit
`sudo bash install.sh update` (git pull → `npm ci --omit=dev` → Migrationen → Rechte → Neustart).
Docker/Compose ist nur eine alternative Variante und wird produktiv nicht genutzt. Bei der
systemd-Installation liegen `.env` und Backups in `/var/lib/openweb` (Dienstbenutzer), der Code
gehoert `root`.

---

## 2. Verzeichnisstruktur

```
server.js                 Einstiegspunkt: Middleware, Setup-Modus, Routen, Cronjobs
routes/
  public.js               Öffentliche API (/api/...): Profil, Rechtstexte, Links, Klicks, Icons, QR, Login + 2FA-Login
  admin.js                Admin-API (/api/admin/...), komplett hinter requireAdminSession
  features.js             Admin-Unterrouter für Profiloptionen, Musikjahr, Wünsche, Papierkorb und Monitor
  navidrome.js            /api/navidrome: Now-Playing + Cover-Proxy (öffentlich), /control (Admin)
  api/status.js           /api/status/now-playing (Quellenauswahl lib/nowplaying.js), Cover-Proxys MA/Spotify
  setup.js                /api/setup (nur im Setup-Modus aktiv)
lib/
  auth.js                 bcrypt, requireAdminSession, IP-Allowlist (IPv4/CIDR)
  paths.js                Pfade fuer beschreibbare Daten (.env, Backups, Statusdatei); OPENWEB_DATA_DIR
  visibility.js           Gemeinsame Link-Sichtbarkeit (Zeitsteuerung/Ablauf/Profil) fuer alle oeffentlichen Pfade
  webauthn-rp.js          WebAuthn RP-ID/Origin aus APP_URL (nicht aus Request-Headern)
  nowplaying-public.js    Oeffentliche Feld-Allowlist fuer Now-Playing (keine internen Server-URLs)
  site-features.js        Profiloptionen, Privatmodus, Musikjahr, letzte Titel
  link-monitor.js         Zeitgesteuerte Prüfung öffentlicher Weblinks und Benachrichtigung
  integrations.js         Verbindungsstatus der drei Musikquellen und von Discord
  nowplaying.js           Aktive Quelle fuer Startseite, Verlauf und Discord (MA → Spotify → Navidrome)
  spotify.js              Spotify-Web-API-Client: OAuth (Authorization Code), Token-Refresh, Now Playing, Cover
  instagram.js            Instagram-Profilabgleich (Business Login for Instagram): OAuth, 60-Tage-Token + Verlaengerung, Abgleich
  redirect-uri.js         OAuth-Redirect-URIs aus APP_URL inkl. Pruefung (https, kein localhost) fuer Spotify/Instagram
  crypto.js               AES-256-GCM encrypt/decrypt/isEncrypted (Key: NAVIDROME_ENCRYPTION_KEY)
  encryption-key-backup.js Verschlüsseltes Backup/Wiederherstellung des Anwendungsschlüssels
  totp.js                 TOTP-Helfer (otplib v13, ±30 s, Replay-Schutz über afterTimeStep)
  validators.js           Serverseitige Eingabeprüfung (safeText, safeUrl, validateEmail, …)
  icons.js                Link-Icons: Dashboard-Icons-Namensliste (Cache), Erkennung, icon_resolved
  metrics.js              Ressourcenmonitor: CPU, RAM, Event-Loop, Anfragen, DB-Pool (30 Tage in PostgreSQL)
  shortcache.js           Kurzzeit-Cache mit geteilten Abrufen (z. B. Now Playing, 2,5 s)
  db.js                   pg-Pool, query(), transaction()
  setup.js                Erkennung/Durchführung des Initial-Setups, schreibt .env
  audit.js                Audit-Log für Admin-Aktionen
  alert.js                Benachrichtigungen (Webhook / SMTP) bei Login, Passwortwechsel, Backup-Fehler
  mailer.js               SMTP-Versand (nodemailer, Timeouts) fuer Alerts und Kontaktformular; Absender = SMTP-Benutzer
  contact.js              Kontaktformular: Einstellungen, Formular-Token, Pruefung, Versand (nichts wird gespeichert)
  botguard.js             Bot-Schutz: IP-Sperrliste (UFW Manager, Listen), Pruefung bei Verdacht (Proof-of-Work), Freigabe-Cookie
  iprange.js              IPv4/IPv6/CIDR-Listen (BigInt-Bereiche, binaere Suche), interne Netze
  maintenance-mode.js     Wartungsmodus: Einstellungen, aktiv/abgelaufen (auto_end), Wartungsseite aus public/maintenance.html, Retry-After
  i18n.js                 Sprache fuer Server-Texte an Besucher (pickLang: Cookie ow_lang / Accept-Language, msg/t mit Woerterbuch de/en)
  changelog.js            Changelog als Daten (parst public/changelog.html) fuer "Was ist neu?" im Admin (Feature-Versionen X.Y.0)
  og.js                   Link-Vorschau: Meta-Tags (applyMetaTags), Vorschaubild speichern/pruefen, Crawler-Erkennung, Song-Zeile
  backup.js               Tägliche JSON-Backups nach ./backups (Rechte 600)
  s3-backup.js            Optionaler S3-Upload, Testdatei, Zugangsdaten und Status
  backup-format.js        Verschlüsseltes S3-Dateiformat mit authentifizierter Kennung
  backup-pq.js            Zusätzliche ML-KEM-768- und AES-256-GCM-Schicht für S3-Kopien
  maintenance.js          Aufräumen alter Sessions / Klickdaten und Monitor-Messpunkte (30 Tage)
  navidrome.js            Subsonic-API-Client inkl. Radiosender-Erkennung; saveSettings/getSettings (Anmeldedaten verschluesselt), testConnection/probeServer, fetchCoverArt (Cover-Proxy + Discord)
  musicassistant.js       Music-Assistant-API-Client inkl. testConnection (verstaendliche Fehler + code)
  discord.js              „Now Playing“-Discord-Webhook (Polling alle 10 s, Warteschlange mit Wiederholungen, Schutz vor Doppelmeldungen)
  element.js              „Now Playing“ für Element/Matrix (Client-Server-API, optionales In-Place-Update per m.replace)
  analytics.js            User-Agent-/Länder-Parsing für Statistiken
db/
  migrate.js              Führt db/migrations/*.sql der Reihe nach aus (Tabelle `migrations`)
  migrations/NNN_*.sql    Schema-Migrationen (fortlaufend nummeriert, nie nachträglich ändern; zuletzt 036: sponsored_links)
  seed.js / reset.js      Initialdaten / Datenbank leeren
public/                   Statische Dateien (werden 1:1 ausgeliefert!)
  index.html, admin.html, login.html, setup.html, changelog.html, impressum.html, datenschutz.html …
  css/themes.css          Alle Themes ausser "Dunkel" (Farbrollen + --ow-Material-Tokens), Farbfelder des Design-Waehlers
  css/admin-ds.css        Design-System nur fuer Admin + Login (--ds-*-Tokens, Seitenleiste, Karten, Kacheln, Inter); Startseite nie
  fonts/inter/            Inter 400/500/600/700 (Latin-Subset, WOFF2, OFL – LICENSE.txt) fuer Admin + Login
  maintenance.html        Template der Wartungsseite (Platzhalter __MT_…__, nie direkt ausgeliefert)
  js/maintenance.js       Countdown + Neuladen auf der Wartungsseite
  js/botguard.js          Bot-Pruefung im Browser (startet js/botguard-worker.js, schickt Loesung an /__botguard/verify)
  js/theme-init.js        Theme frueh setzen (kein Aufblitzen), Theme-Liste window.OpenWebThemes
  js/i18n.js              Sprache der Besucherseiten (de/en): Woerterbuch, data-i18n-Markierungen, Umschalter, window.OpenWebI18n
  js/api-client.js        window.api – einziger Weg, wie das Frontend das Backend aufruft
  js/app.js               Öffentliche Seite
  js/profile-extras.js    Profilstatus, Saison, Hintergrund, Coverfarben und Musikaktionen
  js/admin-features.js    Optionale Funktionen in den bestehenden Admin-Tabs
  js/legal.js             Rechtstexte: sichere Ausgabe, Absätze und Zeilenumbrüche
  js/icons.js             Icon-Darstellung (createResolved, Material-Symbole, Stil weiß/bunt)
  js/admin-ui.js          Admin-Rahmen ohne Fachlogik: Seitenleisten-Gruppen, Offcanvas, Benutzermenue, einklappbare Karten, Kachel-Symbole, Footer
  js/admin.js             Admin-Oberfläche (eine große IIFE)
  js/login.js             Login-Seite inkl. TOTP/WebAuthn
  js/sw-register*.js      Service-Worker-Registrierung
  sw.js                   Service Worker (Network-First, cached nie /api/)
scripts/bump-version.sh   Versionserhöhung (siehe Abschnitt 8)
scripts/restore-encryption-key.js Offline-Wiederherstellung aus verschlüsseltem Schlüssel-Backup
scripts/decrypt-backup.js Offline-Entschlüsselung einer S3-Kopie in eine neue JSON-Datei
scripts/generate-backup-key.js Offline-Schlüsselpaar für ML-KEM-768 außerhalb des Projekts erzeugen
scripts/change-password.js Admin-Passwort auf der Kommandozeile setzen (normalisiert E-Mail, beendet Sitzungen)
.githooks/pre-commit      Automatische Patch-Erhöhung bei jedem Code-Commit
install.sh                Interaktive Installation auf Linux (systemd, nginx, Docker-DB)
Dockerfile, docker-compose.yml, .dockerignore, nginx-lb.conf.example
```

---

## 3. Befehle

| Zweck | Befehl |
|-------|--------|
| Abhängigkeiten installieren | `npm install` (aktualisiert auch `package-lock.json`) |
| Server starten | `npm start` |
| Entwicklung mit Auto-Reload | `npm run dev` (integrierter Node.js-Watch-Modus) |
| Migrationen ausführen | `npm run db:migrate` (läuft auch automatisch beim Serverstart) |
| Seed / Reset | `npm run db:seed` / `npm run db:reset` |
| Version erhöhen | `npm run version:patch` / `version:minor` / `version:major` |
| Git-Hook aktivieren | `npm run hooks:install` (einmalig pro Klon) |
| Sicherheits-Check der Pakete | `npm audit` (Ziel: 0 Funde) |
| Docker | `docker compose up -d` |
| Linux-Installation | `bash install.sh` (`update`, `change-password`, `reset-db`, `logs`) |
| Verschlüsselungsschlüssel offline wiederherstellen | `node scripts/restore-encryption-key.js <Schlüssel-Backup.json>` (im Projektverzeichnis; Passphrase wird verdeckt abgefragt) |

**Tests:** `npm test` führt die Tests in `test/` mit Node.js aus. Sie brauchen keine Datenbank
und keine externen Dienste. Änderungen zusätzlich manuell im Browser prüfen – besonders Login (Passwort, TOTP, WebAuthn) und Admin-Funktionen.
Ohne lokales PostgreSQL lässt sich der Server gegen **PGlite** testen (`@electric-sql/pglite` +
`@electric-sql/pglite-socket` in einem separaten Ordner installieren, nicht ins Projekt).

**Windows:** Die `version:*`-Skripte und der Git-Hook sind Shell-Skripte – in **Git Bash** ausführen
(unter `cmd`/PowerShell ist `sh` meist nicht im PATH). Für lokale Entwicklung über http
`NODE_ENV=development` in die `.env` schreiben, sonst ist das Session-Cookie `secure` und der Login
klappt nur über https.

---

## 4. Konfiguration (Umgebungsvariablen)

Vorlage: `.env.example`. Die `.env` enthält Secrets → **niemals committen, loggen oder ausgeben**
(ist in `.gitignore` und `.dockerignore`).

| Variable | Pflicht | Bedeutung |
|----------|---------|-----------|
| `NODE_ENV` | – | Standard **`production`** (sichere Voreinstellung). Nur lokal `development` setzen. |
| `PORT` | – | Standard 3000 |
| `APP_URL`, `PUBLIC_DOMAIN` | – | Öffentliche URL/Domain (Sitemap, OG-Tags, erlaubte Origins für CSRF-Prüfung, WebAuthn-RP, Redirect-URIs für Spotify und Instagram) |
| `DATABASE_URL` | ja* | PostgreSQL-URL (*alternativ `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`) |
| `POSTGRES_PASSWORD` | Docker | Passwort des Postgres-Containers (muss zu `DATABASE_URL` passen) |
| `SESSION_SECRET` | ja | Zufälliger 64-Hex-Wert, Server startet sonst nicht |
| `SESSION_MAX_AGE_MS` | – | Absolute Anmeldedauer ab Login, Standard und Obergrenze 24 Stunden |
| `NAVIDROME_ENCRYPTION_KEY` | ja | 32 Byte Hex – verschlüsselt Navidrome-Benutzername und -Passwort, MA-Token, Spotify-Client-Secret/-Refresh-Token, Instagram-App-Secret/-Token und SMTP-Passwort in der DB. Schlüssel-Backup im Admin separat erstellen und Passphrase getrennt aufbewahren. |
| `ADMIN_EMAIL` | – | E-Mail des initialen Admins (Seeding) |
| `ADMIN_PASSWORD`, `NAVIDROME_PASSWORD` | – | **Nur für das Seeding**, danach aus der `.env` entfernen |
| `NAVIDROME_URL`, `NAVIDROME_USERNAME`, `NAVIDROME_POLL_INTERVAL_SEC` | – | Initiale Navidrome-Daten (Seeding) |
| `ADMIN_IP_ALLOWLIST` | – | Kommagetrennte IPv4-Adressen/CIDR für Admin-Zugang (leer = alle) |
| `TRUST_PROXY` | – | Anzahl vorgeschalteter Proxys (Standard 1). **Ohne Proxy `0` setzen**, sonst ist die Client-IP fälschbar |
| `HOST` | – | Bind-Adresse. Hinter einem Reverse Proxy auf `127.0.0.1` setzen, damit der Node-Port nicht direkt erreichbar ist. Leer = alle Schnittstellen |
| `OPENWEB_DATA_DIR` | – | Ordner fuer beschreibbare Daten (`.env`, Backups, `.last-track-id`). systemd-Installation nutzt `/var/lib/openweb`. Leer = Projektordner |
| `DATA_RETENTION_DAYS` | – | Aufbewahrung von Klickdaten (Standard 365) |
| `BACKUP_DIR` | – | Zielordner für Backups (Standard `./backups`) |

---

## 5. Architektur – wichtige Abläufe

**Start (`server.js` → `finalizeApp`)**
1. `lib/setup.isSetupRequired()`: Setup nötig, wenn keine `DATABASE_URL` konfiguriert ist oder
   noch kein aktiver Admin existiert. Ist die DB **nicht erreichbar**, wird 10× im Abstand von 3 s
   neu versucht und dann beendet – **niemals** in den öffentlichen Setup-Modus wechseln.
2. Setup-Modus: nur `/api/setup` + `setup.html`; nach erfolgreichem Setup beendet sich der Prozess
   (systemd/Docker startet neu).
3. Normalbetrieb: Migrationen → Session-Middleware → Rate-Limits → Routen → Cronjobs (Backup +
   Wartung täglich 03:00, Musik-Verlauf alle 15 s, Discord-Polling alle 10 s, Instagram-Abgleich
   stündlich geprüft / höchstens einmal pro Tag).

**Middleware-Reihenfolge (relevant für Sicherheit)**
Health-Check → Metrik-Middleware → Helmet/CSP + Security-Header → Schutz vor direktem Abruf von `admin.html` /
`index.html` / `maintenance.html` (auch kodierte Varianten) → CSRF-Prüfung für `/api` (nicht GET/HEAD/OPTIONS; volle
Origin inkl. Port) → Body-Parser (1 MB) → Rate-Limits → *(nach Setup-Prüfung)* `/sw.js`-Route →
`express.static(public, { index: false })` → Session → Limits für Public (120/min je IP für `/api`) und
Admin (600 je 15 min) →
`Cache-Control: no-store` für `/api/admin` + `/api/login` → Router → dynamische Startseite `/` →
404 → Error-Handler.
**Wichtig:** Kein `express.static` vor den dynamischen Routen `/` und `/sw.js` einbinden, sonst
greifen „Profil nicht öffentlich“, Custom CSS, OG-Tags und die Cache-Header des Service Workers nicht.
Ein Aufruf des Admin-Bereichs erzeugt ~18 API-Anfragen – Limits nicht unter diese Größenordnung
senken (bei 60/15 min wurde man nach wenigen Klicks ausgesperrt). Der Brute-Force-Schutz liegt bei
den Login-Endpunkten, nicht beim Admin-Limit.

**Service Worker (`public/sw.js` / `public/js/sw-register.js`):** Bei einem SW-Update wird **nie automatisch neu geladen**:
Der SW arbeitet Network-First und alle eigenen Assets tragen `?v=<Version>`, die gerade geladene Seite ist also
schon aktuell (früher lud die Startseite nach jedem Update sichtbar ein zweites Mal). `/api/`, `/admin`,
`/login`, `/setup.html`, `/og-image.jpg` sowie Antworten mit `private`/`no-store` werden nie im Cache Storage
abgelegt. Wird während einer Sitzung (> 15 s nach dem Laden) eine neue Version aktiv, feuert `openweb:sw-updated`;
der Admin zeigt dann `#update-notice` mit „Neu laden“ (`bindUpdateNotice`), die Startseite ignoriert es.

**Saisonale Effekte** verwenden public/js/seasons.js für Auswahl, Kalender und gemeinsame
Darstellung in Admin-Vorschau und Profil. Die API prüft season und season_intensity in
lib/site-features.js. Automatik nach Berliner Zeit, Karneval und Ostern relativ zum
Ostersonntag. Bewegung nur per CSS, bei reduzierter Bewegung oder erzwungenen Farben aus.

**Profilwetter** wird über /api/profile/weather geladen. Ortssuche per POST /api/admin/settings/weather/locations
über Open-Meteo Geocoding. weather_location in site_features.options enthält label, lat, lon, timezone und optional elevation.
Ohne Auswahl gilt Oberursel (TS). Standort nur im Admin ausgeben, öffentlich nur localTime für die Ortszeit. Die Karte
„Wetter“ nutzt /api/admin/settings/weather (PUT/DELETE mit confirmAction, POST /test).
weather_provider in site_features.options ist openweather (Standard für Altbestand), openmeteo
oder dwd (Bright Sky). Anbieter, Aktivierung und weather_digits (0 oder 1) nur über die
Wetterroute ändern. Für DWD zuerst aktive SYNOP-Stationen in 30 km Umkreis suchen, bei
bekannter Ortshöhe Stationen innerhalb ±150 m bevorzugen. Die Temperaturstation anhand
fallback_source_ids.temperature bzw. source_id bestimmen und nur im Admin anzeigen.
Der Vergleich nutzt die einzelnen Testaufrufe und verändert weder Einstellungen noch Cache.
Den verschlüsselten Schlüssel in site_features.weather_key_encrypted nur für OpenWeatherMap
auslesen, bei Anbieterwechsel behalten. Abruf-URLs nie loggen. lib/weather.js teilt Abrufe
bis zur nächsten vollen oder halben Stunde. Bei verzögerten Daten einmal nach fünf Minuten nachfragen.
Im Profil Abrufzeit und Messzeit getrennt ausgeben. Es gelten bei Fehlern fünf Minuten bis zum nächsten Versuch und höchstens zwei Stunden
alte Daten. Quellenhinweis in der Fußzeile anhand des Anbieters der gelieferten Daten wählen.

**Profilangaben** werden in site_features.options gespeichert. public/js/profile-badges.js teilt
Kalenderlogik und Symbolauswahl zwischen Server, Profil und Admin-Vorschau. Nur berechnetes Alter
und Resttage freigeben, nie birth_date. Berliner Kalendertag, am 29. Februar in normalen Jahren
den 28. Februar verwenden.

**Anmeldefrist** wird nach jedem vollständigen Login über loginAt gesetzt. lib/admin-session.js
prüft die absolute Grenze direkt nach der Session-Middleware auch für öffentliche Routen.
Bestehende Sitzungen ohne Zeitstempel verfallen.

**Login-Ablauf (`routes/public.js`)**
`POST /api/login` → Passwort prüfen (oder passwortlos, wenn WebAuthn-Key vorhanden) → ist 2FA
aktiv, wird eine neue Session mit `pendingUserId` erzeugt → `POST /api/login/totp` bzw.
`/api/login/webauthn/options` + `/verify` → `completeLogin()` erzeugt erneut eine **neue
Session-ID** mit `userId`. Der Fehlversuchszähler wird erst nach vollständigem Login zurückgesetzt.

**Admin-Schutz:** `routes/admin.js` nutzt `router.use(requireAdminSession)`: Session vorhanden,
IP erlaubt, Benutzer existiert und ist aktiv. Die Seite `/admin` prüft die Session zusätzlich
serverseitig; bei Wiederherstellung aus dem Back-Forward-Cache wird sie zur erneuten Prüfung geladen.
Neue Admin-Endpunkte gehören **immer** in diesen Router.

**Affiliate-/Sponsoring-Links** (`links.is_sponsored`) werden auf der Startseite einmal vor allen
Kategorien farbig hervorgehoben. Erst nach Bestätigung des Affiliate-Hinweises folgt ggf. die Passwortabfrage und dann die Navigation mit Klickzählung. Die öffentlichen Link-APIs sortieren diese Links zuerst nach
Position. Kategorie, Sichtbarkeitsregeln, Passwortschutz und Admin-Sortierung bleiben erhalten.

**Links nur für Admins (`links.admin_only`):** Gäste sehen solche Links nirgends; `lib/visibility.isLinkVisible(link,
now, { isAdmin })` lässt sie nur mit `isAdmin: isAdminRequest(req)` (Session mit `userId`) durch – auf `/api/links`,
`/go/:slug`, Entsperren und Klick. Sitemap und `/api/public/links` (API-Key) rufen ohne `isAdmin` auf und
zeigen sie nie. `/api/links` antwortet deshalb mit `Cache-Control: private, no-store` + `Vary: Cookie`.
Die Startseite markiert sie für den Admin mit `.link-admin-tag` („Nur Admin“).

**Passwortgeschützte Links:** Die Ziel-URL wird **nie** ohne Passwort ausgeliefert (`url: null` in
`/api/links` und `/api/public/links`, kein Kurzlink `/go/:slug`, nicht in Sitemap oder
Discord-Klickmeldung) – nur über `POST /api/links/:id/unlock` nach Passwortprüfung
(eigenes Rate-Limit, Versuche werden sofort gezählt).

**Link-Icons (`lib/icons.js`):** Alle Logos kommen aus
[Dashboard Icons](https://github.com/homarr-labs/dashboard-icons), ausgeliefert über den eigenen
Proxy `/api/icon/dashboardicon/<name>/<format>`. Die Namensliste (`tree.json`) wird beim Start im
Hintergrund geladen und 24 h gecacht. Die API liefert zu jedem Link `icon_resolved`:
`dashboard` (Logo), `image` (eigene Bild-URL) oder `generic` (Material-Symbol `link`/`mail`/`phone`).
Reihenfolge: gewähltes `dashboardicon:…` → altes `simpleicon:…` (gleichnamiges Dashboard Icon) →
Bild-URL → Erkennung aus Hostname/Titel → Symbol. `mailto:`/`tel:` bekommen immer das Symbol.
Gespeicherte Icon-Werte werden **nie** umgeschrieben, nur bei der Ausgabe aufgelöst.
Stil pro Seite über `profile.icon_style` (`white`|`color`) → Klasse `icons-white`/`icons-color` am
`<body>`. „Weiß“ nutzt den SVG-Filter `#icon-mono-white` (in `index.html` und `admin.html`):
farbige/dunkle Pixel → weiß, weiße Pixel → transparent. Logos mit farbigem Motiv auf dunkler
Kachel (z. B. Plex) werden sonst zur weißen Fläche – dafür in `WHITE_STYLE_VARIANTS`
(`lib/icons.js`) die `-light`-Variante eintragen und im weißen Stil per Screenshot prüfen.
Keine Emojis oder Simple Icons mehr als Link-Icons einführen.

**Performance & Caching (nicht aushebeln):**
- HTML-Seiten mit eigenen CSS/JS-Verweisen über `sendHtml()` (bzw. `versionAssets()` beim
  Startseiten-Template) ausliefern: hängt `?v=<Version>` an (`/js/*.js`, `/*.css`, `/css/*.css`),
  solche Dateien bekommen `Cache-Control: max-age=1 Jahr, immutable`. Neue Seiten also **nicht** per
  `res.sendFile`.
- **Keine öffentlich benötigten Dateien unter Pfaden, die mit `/admin` beginnen.** Produktiv sperrt ein
  vorgeschalteter Zugriffsschutz (NetBird) per Präfix alles ab `/admin` – auch `/admin.css`. Die
  Login-Seite (`/login`) und ihre Assets müssen ohne diesen Schutz erreichbar sein; deshalb liegt das
  Admin-/Login-Stylesheet unter `/css/admin.css`.
- „Now Playing“ (`lib/navidrome.js`, `lib/musicassistant.js`) ist per `shortCache` 2,5 s gecacht,
  Spotify (`lib/spotify.js`) 4 s (Rate-Limit; bei HTTP 429 wird `Retry-After` abgewartet und der letzte
  Stand weitergegeben). Alles wird von allen Besuchern geteilt; das Frontend fragt nur bei sichtbarem
  Tab alle 3 s nach.
- **Quellenauswahl** nur über `lib/nowplaying.getActiveTrack()` (Startseite, Musik-Verlauf, Discord):
  laufende Wiedergabe vor pausierter, dann Music Assistant → Spotify → Navidrome. Jeder Track trägt
  `source` (`musicassistant`|`spotify`|`navidrome`); das Frontend zeigt daraus das Quellen-Logo
  (Dashboard Icons über den eigenen Proxy). Neue Quellen in `lib/nowplaying.js`,
  `lib/nowplaying-public.js` (`PUBLIC_SOURCES`), `lib/discord.js` (`SOURCE_META`) und `MUSIC_SOURCES`
  in `public/js/app.js` + `public/js/admin.js` eintragen.
- **Spotify:** eigene App im Spotify Developer Dashboard (Development Mode verlangt seit 2026 ein
  Premium-Konto, max. 5 Nutzer). Redirect-URI ist `<APP_URL>/api/admin/spotify/callback` und muss dort
  exakt eingetragen sein. Ablauf: `POST /api/admin/settings/spotify/authorize` legt einen einmaligen
  `state` in der Admin-Session ab (10 min gültig) → Spotify → `GET /api/admin/spotify/callback` prüft
  `state`, tauscht den Code und speichert den Refresh-Token verschlüsselt. Access-Tokens bleiben nur im
  Speicher; ein widerrufener Refresh-Token (`invalid_grant`) trennt die Verbindung. Neue
  Client-ID/-Secret verwerfen die bestehende Anmeldung. Cover nur von `https://i.scdn.co` über
  `/api/status/spotify-cover`; der Spotify-Link (`spotifyUrl`) ist intern und geht nur an Discord.
- **Einrichtungsassistenten** (Musik-Tab, Instagram im Profil-Tab): gemeinsame Logik `createSetupWizard()` in
  `public/js/admin.js` (Fortschritt, Schritte, Zurück/Weiter, „Manuell einrichten“, „Assistent“-Knopf
  im Formular). Markup je Dienst: `#<name>-wizard` mit leerer `.wizard-progress` (wird per JS gefüllt),
  `.wizard-step[data-step]` und `.wizard-nav` (`.wizard-back`/`.wizard-next`/`.wizard-skip`). Der Assistent
  läuft in einem **schwebenden Fenster** (`<dialog class="dialog wizard-dialog">`, beim Start per JS um das
  Markup gebaut, Titel aus `opts.title`); in der Karte steht stattdessen `.wizard-teaser` („Einrichtung
  starten/fortsetzen“, „Manuell einrichten“), solange `isConfigured()` falsch ist, sonst das Formular.
  Das Fenster öffnet sich nur per Knopf bzw. `open()`/`finish()`/`reopen()` (Rückkehr von OAuth), nie
  ungefragt beim Tab-Wechsel; Schließen/Escape behält den Fortschritt. Fortschritt nur in
  `localStorage` `openweb-<name>-wizard` (Komfort, `manual: true` = Formular).
  - Navidrome: Server (`POST /settings/navidrome/test` mit `{ url, probe: true }`, ohne Zugangsdaten) →
    Anmeldung (Test mit `{ url, username, password }` **vor** dem Speichern) → Abschlusstest.
  - Music Assistant: Server (Probe ohne Token; `code: 'auth'` = Server gefunden) → Token (Test, dann
    speichern) → Benutzer (Liste aus `/settings/musicassistant/users`) → Abschlusstest
    (`POST /settings/musicassistant/test`).
  - Spotify: App anlegen → Redirect-URI → Zugangsdaten (speichert mit `enabled: true`) → Verbinden →
    Abschlusstest. Rückkehr `/admin?spotify=connected` zeigt den Abschluss, Fehler Schritt 4 mit Hilfe.
    Redirect-Prüfung vom Server (`lib/spotify.getRedirectUriStatus`: https Pflicht, http nur für
    127.0.0.1/[::1], nie `localhost`).
- **Instagram-Profilabgleich** (`lib/instagram.js`, Karte + Assistent im Admin-Tab „Profil“): nur
  Business-/Creator-Konten, eigene Meta-App („API-Einrichtung mit Instagram-Login“, Instagram-App-ID
  und -Secret). Redirect-URI `<APP_URL>/api/admin/instagram/callback`. Ablauf wie bei Spotify
  (`state` in der Session) → Code-Tausch → langlebiger Token (60 Tage, verschlüsselt). `syncIfDue()`
  läuft stündlich, gleicht höchstens alle 20 h ab und verlängert den Token wöchentlich (frühestens 24 h
  nach Ausstellung); Fehler 190 (abgelaufen/widerrufen) trennt die Verbindung. Übernommen werden nur
  die gewählten Felder (`sync_avatar`, `sync_bio`, `sync_name` → `name` = `@username`, `handle` =
  Anzeigename). Das Profilbild wird nur von `*.cdninstagram.com`/`*.fbcdn.net` (https, ohne
  Weiterleitung, max. 512 KB) geladen und als Data-URL in `profile.avatar_url` gespeichert. Ob
  `biography` abrufbar ist, prüft der Abgleich selbst (`bio_available`); ohne bleibt die Bio unverändert.
- **Navidrome-Anmeldedaten:** Benutzername (`username_encrypted`) und Passwort (`password_encrypted`)
  nur verschlüsselt. Schreiben ausschließlich über `lib/navidrome.saveSettings()` (Admin, Seeding,
  `install.sh change-navidrome`), lesen über `getSettings()` (liefert `username` entschlüsselt; alte
  Klartext-Werte in `username` werden dabei einmalig verschlüsselt und die Spalte geleert).
- **Quellen-Logo** steht in Titelgröße vor dem Titel (`.np-title-row` mit `.np-title-source`), auf der
  Startseite und in der Admin-Vorschau (`#admin-np-source`).
- Music Assistant: `musicassistant_settings.user_id` bestimmt den Benutzer für „Now Playing“.
  Die Player-Zuordnung stammt aus `player_filter` der Music-Assistant-API; ohne eingeschränkte
  Player-Zuordnung wird vorsichtshalber keine Music-Assistant-Wiedergabe ausgegeben (in MA selbst
  heißt ein leerer Filter „alle Player“). Titel/Cover/Position kommen aus `current_media` (Rückfälle:
  Gruppen-/Sync-Leiter, aktive Queue); unter mehreren Playern gewinnt laufend vor pausiert,
  `available: false`/`enabled: false` zählen nicht. Die Benutzerliste ist 5 min gecacht und bleibt bei
  Abruffehlern gültig; Fehler beim Abruf überbrückt der letzte Stand 15 s, nach 3 Fehlern in Folge
  pausieren Abfragen 20 s. Cover-URLs mit `/imageproxy` werden immer auf die eingetragene MA-Adresse
  umgeschrieben (MA meldet oft eine interne Basis-URL); andere Origins werden nicht abgerufen.
  Zuordnung gilt auch über `legacy_ids` (zusammengelegte Player). Diagnose: `diagnose()` liefert Grund
  (`reason`) + sichtbare Player; `POST /api/admin/settings/musicassistant/test` ohne Body gibt sie als
  `diagnosis` zurück (Admin: Knopf „Verbindung prüfen“). Achtung: `players/all` zeigt über den Token nur
  Player, die dessen Benutzer sehen darf – nicht zugewiesene Player fehlen dort oft ganz.
- Die öffentliche Player-Fortschrittsanzeige wird über `profile.player_progress_style` (`time`|`line`;
  `line` zeigt eine fortschrittsgekoppelte Wellenform plus Zeitanzeige) konfiguriert; das Frontend liest sie
  beim Laden über `/api/profile` und übernimmt Änderungen live aus `/api/status/now-playing`.
- Icon-Proxy `/api/icon/dashboardicon` cacht Logos 7 Tage im Speicher (max. 400) und zählt
  nicht zum API-Limit (eigenes Limit 600/min) – sonst verbrauchen viele Links das Kontingent.
- Admin: Daten erst laden, wenn sie gebraucht werden (Vorschau-iframe, Icon-Vorschläge,
  Musik-Vorschau und Monitor nur bei offenem Tab). Laden beim Anzeigen eines Tabs immer über
  `onTabShown('<name>', fn)` in `public/js/admin.js` (Ereignis `admin-tab-change` aus `switchTab`).
  **Nicht** `document.querySelector('[data-tab="…"]')` beobachten: der Selektor trifft zuerst den
  Knopf in der Seitenleiste, der nie versteckt wird (so lud die Statistik nur beim Start im
  versteckten Tab). Den Bereich selbst mit `.tab[data-tab="…"]` ansprechen.
- **„Was ist neu?“** (`bindWhatsNew` in `public/js/admin.js`, `GET /api/admin/whats-new?since=&limit=`,
  `lib/changelog.js`): Nach einem Update zeigt der Admin einmalig ein Fenster mit allen **Feature-Versionen
  (X.Y.0)** seit der zuletzt gesehenen Version (`localStorage` `openweb-admin-seen-version`; ohne Wert nur die
  aktuelle Feature-Version). Quelle ist `public/changelog.html` – Patch-Versionen erscheinen dort nicht.
  Changelog-Einträge von Minor-/Major-Versionen deshalb so schreiben, dass sie ohne Kontext verständlich sind
  (`<strong>Bereich:</strong> Text`), und das Format der `<h2>` (`DATUM — OpenWeb vX.Y.Z (Titel)`) beibehalten.
- Statistik (`GET /api/admin/stats/links?days=&tz=`): Zeitraum = volle Kalendertage inkl. heute in
  der Browser-Zeitzone `tz` (nur Namen aus `pg_timezone_names`, sonst UTC); `timeline[].day` kommt
  als Text `YYYY-MM-DD`, nie als DATE (würde in JSON um einen Tag verrutschen).

**Bot-Schutz (`lib/botguard.js`, Karte in Admin > Einstellungen > Sicherheit):** Middleware direkt nach
Helmet/Security-Headern (vor CSRF, Body-Parser, Static, Routen), aktiv erst nach `botguard.init()` in
`finalizeApp`. Reihenfolge: (1) IP in Sperrliste → 403 (HTML bzw. JSON fuer `/api`), gilt fuer alles ausser
`/health`; (2) `POST /__botguard/verify` (Proof-of-Work-Loesung → Cookie `ow_bg`, HMAC aus `SESSION_SECRET`,
an User-Agent gebunden, HttpOnly/SameSite=Lax/Secure in Produktion); (3) Pruefseite nur fuer Seitenaufrufe
(GET ohne Dateiendung oder `.html`, nicht `/api`, `/admin*`, `/login`) bei Verdacht (`suspicionReason`: Bot-UA,
kein UA, fehlendes Accept-Language, Chrome ohne `Sec-Fetch-Mode`, > `rate_per_min` Seitenaufrufe/IP) oder
Modus „alle“. Nie geprueft/gesperrt: interne Netze (`iprange.isInternal`: LAN, 100.64/10, ULA, Loopback) und
die Freigabeliste; `GOOD_BOTS` (Vorschau, Suche, Monitoring) nur ohne Pruefung, Sperrliste gilt. **Neue
Seiten/Vorschau-Crawler/Monitoring-Dienste beachten** (`isNavigation`, `GOOD_BOTS`), sonst sehen sie die Pruefseite.
UFW Manager: `GET <url>/api/v1/blocked` (+ optional `/api/v1/lists`) mit `Authorization: Bearer ufwm_api_…`
(Token verschluesselt), Intervall `ufw_interval_min`; letzte Liste in `ufw_entries` (bleibt bei Fehlern aktiv).
Setzt korrektes `TRUST_PROXY` voraus (sonst sieht der Schutz nur die Proxy-IP, die als intern gilt).

**Link-Vorschau / Open Graph (`lib/og.js`, Karte in Admin > Profil):** `/` setzt Titel, Beschreibung,
`og:*`/`twitter:*` und `theme-color` (Akzentfarbe des Standard-Designs = Embed-Farbe in Discord) ueber
`og.applyMetaTags()`. Vorschaubild 1200x630 unter `/og-image.jpg?v=<Version>` aus `og_settings.image`
(BYTEA, eigene Tabelle – nie in `profile`, sonst landet es in `SELECT *`). Erzeugt wird es im Admin per
Canvas (`renderOgImage()` in `public/js/admin.js`, Farben per kurzem Umschalten von `data-theme` gelesen);
`scheduleOgSync()` vergleicht einen Hash der Eingaben (`og_settings.image_key`) und erzeugt neu, ausser bei
eigenem Bild (`custom`). Ohne Bild dient das Profilbild (kleine Karte). **Kein SVG als `og:image`** (Discord
& Co. zeigen es nicht). „Hört gerade“ nur fuer Vorschau-Crawler (`og.isCrawler`), max. 0,8 s Wartezeit.
Profilbild nie als Data-URL in Meta-Tags/JSON-LD einbetten.

**Discord „Now Playing“ (`lib/discord.js`):** Laeuft nur auf dem Server (Takt per `setTimeout`-Kette alle 10 s, kein
Ueberlappen, Watchdog 60 s) und haengt nicht an Besuchern der Startseite. Quelle wie ueberall `getActiveTrack()`. Ein neuer
Titel wird sofort samt Cover zur Nachricht gebaut (Cover nie spaeter nachladen – bei Wiederholungen liefe sonst schon der
naechste Titel) und in eine Warteschlange (max. 5, FIFO) gelegt. Wiederholt werden Netzwerkfehler, Zeitueberschreitungen
(15 s), 429 (`Retry-After`/`retry_after`) und 5xx mit Backoff 5 s → 2 min, hoechstens 6 Versuche bzw. 15 min; 400/413 mit
Anhang sofort ohne Cover, andere 4xx nie. Titel-Schluessel = normalisierter Titel + Menge der Interpreten (`trackKey`, MA
und Navidrome schreiben Interpreten unterschiedlich); in den letzten 10 min Gemeldetes wird nicht erneut gemeldet (Rueckfall
auf eine Quelle mit veraltetem Stand). Zuletzt gemeldeter Titel als JSON `{ key, at }` in `LAST_TRACK_FILE` (altes
Format `Titel::Interpret::Album` wird noch gelesen). Navidrome-Cover ueber `lib/navidrome.fetchCoverArt()`, nicht per
HTTP an den eigenen Server. Der Admin-Test (`sendDiscordWebhook`) gibt Discord-Fehler als 502 zurueck. Webhook-URL nie loggen.

**Element / Matrix (`lib/element.js`, Karte in Admin > Einstellungen > Benachrichtigungen):**
Nutzt die offizielle Matrix Client-Server-API (`PUT /_matrix/client/v3/rooms/{roomId}/send/m.room.message/{txnId}`),
da Matrix keinen nativen editierbaren Webhook besitzt (nur **unverschlüsselte** Räume). Das Access-Token liegt
verschlüsselt in `element_settings` (`access_token_encrypted`), wird nie zurückgegeben und bei einem Wechsel der
Homeserver-URL neu angefordert. Im Live-Modus (`live_enabled`) wird bei Titel-/Pausenwechseln dieselbe Nachricht
per `m.replace` aktualisiert (`element_live` speichert dazu den Ziel-Hash und die **ursprüngliche** `event_id` —
nach Matrix-Spezifikation zeigen alle Edits auf das Original); optional mit den letzten fünf Titeln (`show_recent`).
Bei `M_NOT_FOUND`/404 oder über „Live-Nachricht zurücksetzen“ wird neu angelegt. Respektiert den Privatmodus,
protokolliert Versuche in `element_delivery` (30 Tage) und erscheint im Integrationsmonitor.

**Zusatzfunktionen ab 4.1** werden im Admin in den bestehenden Tabs geladen (`onTabShown`).
`routes/features.js` hängt als Unterrouter hinter `requireAdminSession`. Einstellungen in
`site_features.options` nur über `validatePatch()` ändern. Die öffentliche Profil-Antwort nutzt
`publicOptions()` als Positivliste. Hintergrund und Bento-Bilder sind lokale WebP-Dateien in der
Datenbank. `/api/links/:id/photo` prüft zusätzlich zur Link-Sichtbarkeit das Layout und den Passwortschutz.
Tag- und Nachtdesign werden vor dem ersten Zeichnen in `theme-init.js` nach Besucherzeit gewählt.
Bei einer manuellen Wahl führt „Automatisch“ zum Zeitplan zurück.

- `musicState()` teilt den Abruf von Fortschrittsstil, Sichtbarkeit und Privatmodus für eine Sekunde.
  Änderungen an Profil und Privatmodus invalidieren den Cache sofort. Der Privatmodus sperrt Titel,
  Cover, neue Einträge im Verlauf, Musikwünsche, öffentliche Historie, Song-Vorschau und Discord-Musikversand.
  Beim Wechsel wird die Discord-Warteschlange geleert. Bereits gesendete Nachrichten bleiben bestehen.
- `GET /api/music/recent` liefert höchstens fünf vorherige Titel und Künstler auf Wunsch.
  `POST /api/music/requests` nimmt maximal fünf Vorschläge je IP und Stunde an, bis 100 offen sind.
  Moderation nur im Admin, ohne automatische Wiedergabe. Das Musikjahr wertet `music_history` in
  Europe/Berlin aus. Es gibt keine rückwirkende Messung der tatsächlichen Hördauer.
- Optionaler Discord-Live-Modus merkt sich in `discord_live` den Fingerabdruck des Ziels und die
  Nachrichten-ID. Im Live-Modus ersetzt der neueste Zustand ältere Warteschlangeneinträge.
  `discord_delivery` verzeichnet Versuche ohne Webhook-URL oder Fehlerantworten von Discord.
  `lib/integrations.js` hält echte Verbindungszeitpunkte im Arbeitsspeicher.
- Die Linküberwachung prüft öffentliche HTTP(S)-Standardports höchstens alle sechs Stunden,
  validiert die Zieladresse bei jedem Sprung und löst nach zwei Fehlern eine Meldung über `lib/alert.js`
  aus. Nach einer erfolgreichen Prüfung kann ein neuer Ausfall erneut gemeldet werden.
- Im Papierkorb behalten Links ihre IDs und Kurzlinks. `deleted_at` gehört zu `visibilityColumns()`.
  Kategorien werden mit den bisherigen Zuordnungen in `category_trash` abgelegt. Die Wartung löscht
  Papierkorbeinträge, Musikwünsche und Discord-Protokolle nach 30 Tagen.

**Kontaktformular (`lib/contact.js`, Karte in Admin > Einstellungen > Benachrichtigungen):** Knopf
`#contact-btn` auf der Startseite nur bei `profile.contact_enabled` (`/api/profile`: Formular an, SMTP
aus `alert_settings` eingerichtet, Empfaenger = `contact_settings.recipient` oder `alert_settings.email_to`).
Ablauf: `GET /api/contact/token` (signierter Zeitstempel, HMAC mit `SESSION_SECRET`) → `POST /api/contact`
mit Token, Feldern, `consent: true` und Honeypot `website`. Token fruehestens nach 3 s, hoechstens 2 h alt,
einmalig. Limits: 5 Versandversuche pro IP und Stunde (`routes/public.js`), 30 pro Stunde gesamt
(`lib/contact.js`). Besucher-Adresse nur als `Reply-To`, nie als Absender; Betreff ohne Zeilenumbrueche.
Fehler an Besucher ohne SMTP-Details (502), Admin-Test mit Details. Nachrichten werden nicht gespeichert.
SMTP-Versand immer ueber `lib/mailer.sendMail()` (nicht direkt nodemailer).

**Ressourcenmonitor (`lib/metrics.js`, Admin-Tab „Monitor“):** Messpunkt alle 10 s, 360 Punkte
(1 h) nur im Arbeitsspeicher; `GET /api/admin/metrics?since=<ts>` liefert nur neue Punkte. Die
Middleware zählt jede Anfrage (Dauer, 5xx) – sie muss vor allen Routen stehen.
Diagramme (`bindMonitor` in `public/js/admin.js`): Definition je Diagramm in `CHARTS` (Reihen mit
`value` für die Achse und `format` für die Werte-Box). Zeitachse über `t` der Messpunkte, Lücken über
30 s unterbrechen die Linie. Fadenkreuz per Maus/Touch/Pfeiltasten (`hoverT`, für alle Diagramme
gleich); die Werte-Box (`.monitor-tooltip`) wird per `textContent` befüllt.

**Wartungsmodus (`lib/maintenance-mode.js`, Karte in Admin > Einstellungen > Status):** Ist er aktiv
(`maintenance_settings.enabled` und nicht per `auto_end` abgelaufen), liefert `/` Besuchern die Wartungsseite aus
dem Template `public/maintenance.html` (`renderPage`, Platzhalter nur per Replacer-Funktion, Nutzertexte mit
`escapeHtml`) mit Status 503 + `Retry-After` (bis Countdown-Ende, sonst 1 h) oder 404, `Cache-Control: no-store`
und `noindex`. Eingeloggte Admins sehen die Startseite mit Banner (`.maintenance-banner`), `/?preview=maintenance`
zeigt ihnen die Wartungsseite. Nur `/` ist betroffen – Impressum/Datenschutz (Pflicht), `/go/…`, `/api` und
Admin bleiben erreichbar. Abgelaufenes `auto_end` schaltet `getSettings()` dauerhaft aus (5 s Cache, Ablauf wird
sofort beachtet). `public/maintenance.html` darf nie direkt ausgeliefert werden (Pfad-Waechter in `server.js`).
Leere Texte = Standardtexte ueber `js/i18n.js` (`maintenance.*`), eigene Texte werden nicht uebersetzt.

**Sprachen (Deutsch/Englisch, nur Besucherseiten):** `public/js/i18n.js` (synchron im `<head>` nach
`theme-init.js`) erkennt die Sprache: Cookie `ow_lang` (Umschalter) → Browsersprachen (erste mit `de`/`en`)
→ sonst Englisch; ohne Browsersprache Deutsch. Der deutsche Text bleibt im HTML (Rueckfall ohne JS) und wird
ueber Markierungen getauscht: `data-i18n="key"` (Text), `data-i18n-attr="title:key;aria-label:key"`,
`data-lang-only="en"` (eigenes Element je Sprache fuer Absaetze mit Links/Code). In JS
`window.OpenWebI18n.t('key', { var })`; Umschalten loest `openweb:langchange` aus (app.js zeichnet dynamische
Texte neu). Bis zur Uebersetzung ist die Seite unsichtbar (`html.i18n-pending`, max. 2,5 s). Der Umschalter
„DE | EN“ und der Design-Waehler sitzen gemeinsam in `#page-controls`. Server-Texte an Besucher
(Kontaktformular, Link-Entsperren, oeffentliches API-Limit, Pruef-/Sperrseite des Bot-Schutzes) kommen aus
`lib/i18n.js` (`i18n.t(req, key)` bzw. `pickLang(req)`, gleiche Erkennung). **Regel:** Neue Besucher-Texte immer
in beiden Woerterbuechern (de **und** en) anlegen, nie fest im Code; Nutzerinhalte (Bio, Linktitel,
Rechtstexte, Changelog-Eintraege) werden nicht uebersetzt. Admin, Login, Setup und E-Mails an den Betreiber
bleiben Deutsch. Neue Besucherseiten: `js/i18n.js` einbinden und per `sendHtml()` ausliefern (auch die 404).

**Profil nicht öffentlich (`profile.is_public = false`):** `/`, `/api/profile`, `/api/links` und
`/api/links/categories` liefern dann nur für eingeloggte Admins (Vorschau) Inhalte.

---

**S3-Backups ab 4.2** liegen unter Admin → Daten. `backup.createBackup()` sichert beim Start,
im täglichen Job und manuell zuerst lokal und liefert `{ file, s3 }`. Optional wird dieselbe
Momentaufnahme mit `lib/crypto` verschlüsselt und per AWS-SDK hochgeladen. Die S3-Konfiguration
liegt getrennt vom Export in `s3_backup_settings`. Beide Schlüssel nur zusammen verschlüsselt
speichern, nie an den Browser senden und bei einem Endpunktwechsel erneut anfordern. Ändern und
Entfernen sowie der Schreibtest erfordern Passkey oder Passwort. Der Schreibtest nutzt das gespeicherte Ziel
auch bei ausgeschalteten Uploads. Keine SDK-Fehlertexte weitergeben. Bei Ausfall bleibt die
lokale Sicherung gültig und `backup_fail` meldet den Fehler. Keine Objekte im Bucket löschen.
Der Offline-Befehl in der README benötigt den ursprünglichen Anwendungsschlüssel.

**Post-Quantum ab 4.3** ist optional und betrifft nur neue S3-Kopien. In `pq_public_key` steht
ausschließlich ein öffentlicher ML-KEM-768-Schlüssel (SPKI-PEM). NULL wählt das Format v1.
Private Schlüssel offline erzeugen und aufbewahren. Niemals ins Adminformular, Repository,
Image oder Bucket übernehmen. Format v2 erfordert beim Entschlüsseln den bisherigen Anwendungsschlüssel
und den passenden privaten Schlüssel. Node.js ab 24.7 mit ML-KEM ist für v2 erforderlich.
Fehlt die Unterstützung oder ist der gespeicherte Schlüssel unbrauchbar, Upload abbrechen
und warnen. Kein automatischer Rückfall auf v1. Änderungen nur nach erneuter Bestätigung.

## 6. Sicherheitsregeln (verbindlich)

1. **SQL:** ausschließlich parametrisierte Queries (`$1, $2 …`). Dynamisch zusammengesetzt werden
   dürfen nur feste, im Code definierte Spaltennamen – nie Benutzereingaben.
2. **Eingaben** serverseitig mit `lib/validators.js` prüfen (Texte kürzen, URLs nur http/https/mailto,
   E-Mails validieren, IDs per `router.param` prüfen). Client-Validierung zählt nicht.
3. **XSS:** Im Frontend Inhalte per `textContent` / `createElement` setzen. Wenn `innerHTML` nötig
   ist, **jeden** dynamischen Wert mit `escapeHtml()` escapen. Links immer durch `safeUrl()`.
   Serverseitig in HTML nur mit `escapeHtml()` und bei `String.replace` immer eine
   **Replacer-Funktion** verwenden (`$&`/`$1` in Nutzerdaten sonst aktiv).
4. **CSP ohne `'unsafe-inline'` für Skripte:** Keine Inline-`<script>`-Blöcke und keine
   `onclick=`-Attribute. JavaScript immer als eigene Datei unter `public/js/`. Externe Skripte nur
   mit `integrity`-Hash (SRI) und `crossorigin="anonymous"`.
5. **Secrets:** Passwörter nur als bcrypt-Hash; API-Keys nur gehasht (Klartext wird einmalig
   angezeigt); Zugangsdaten zu Fremddiensten (Navidrome-Benutzername/-Passwort, Music-Assistant-Token,
   Spotify, SMTP) nur mit `lib/crypto.encrypt()` speichern und **nie** an den Client zurückgeben
   (der Navidrome-Benutzername darf im Admin-Formular entschlüsselt angezeigt werden). Keine Secrets loggen.
6. **Auth-Änderungen:** Sensible Kontoänderungen (TOTP einrichten/deaktivieren, Security Key
   hinzufügen/löschen, S3-Konfiguration ändern/entfernen, Schlüssel-Backup/-Wiederherstellung)
   verlangen pro Aktion Passwort oder Passkey über `lib/admin-confirmation.js` (HTTP 428, einmalige
   Passkey-Challenge für Sitzung, Route und Eingaben, fünf Minuten gültig, Benutzerprüfung erforderlich)
   und sind durch `sensitiveAdminLimiter` begrenzt. TOTP-Secrets werden mit `lib/totp.encryptSecret()`
   verschlüsselt gespeichert (Altbestände beim nächsten Login migriert); beim Deaktivieren von TOTP werden
   andere Sessions beendet. Ein aktives TOTP kann nicht ersetzt, nur deaktiviert werden. WebAuthn-Challenges
   (Registrierung **und** Login) liegen ausschließlich in der Session, nicht in
   `users.webauthn_current_challenge`; passwortloser Login erzwingt `userVerification: 'required'`.
   Nach Login immer `req.session.regenerate()`.
7. **Fehlermeldungen:** Im Produktionsmodus keine internen Details (`err.message`, Stacktraces) an
   öffentliche Clients senden.
8. **Neue öffentliche Endpunkte** brauchen eine Begründung, Eingabeprüfung und ggf. eigenes
   Rate-Limit. Zustandsändernde Endpunkte sind POST/PATCH/PUT/DELETE (CSRF-Prüfung greift nur dort).
9. **E-Mail aus Besuchereingaben** (Kontaktformular): Besucher-Adresse nur als `Reply-To`, Absender
   immer die eigene SMTP-Adresse, keine Zeilenumbrueche in Headern, keine automatischen Antworten an
   Besucher-Adressen (sonst Spam-Schleuder).
10. **Proxys auf Fremd-Inhalte** (Cover, Icons) nur mit festem Ziel-Host und festen Content-Types
   durchreichen; SVGs mit Sandbox-CSP. (Music Assistant: Origin des MA-Servers; Spotify: `i.scdn.co`;
   Instagram-Profilbild: `*.cdninstagram.com`/`*.fbcdn.net`.)
11. **Keine Dateien mit Secrets oder Debug-Resten** unter `public/` ablegen – alles dort ist öffentlich.
12. **Link-Sichtbarkeit** (aktiv, Zeitsteuerung, Ablaufdatum, Passwortschutz, „nur für Admin“, „Profil nicht öffentlich“)
    immer über `lib/visibility.js` prüfen – auf **jedem** Pfad, der einen Link anzeigt oder auflöst
    (`/api/links`, `/api/public/links`, `/sitemap.xml`, `/go/:slug`, Entsperren, Klick). Jede Abfrage,
    deren Ergebnis `isLinkVisible()` filtert, muss `visibilityColumns()` mitselektieren; Admin-Ansichten
    übergeben `{ isAdmin: isAdminRequest(req) }`, öffentliche (Sitemap, API-Key) nie.
13. **install.sh** liest die `.env` nie per `source`, sondern als reine Daten (`load_env`, nur
    bekannte Schlüssel). Programmcode gehört `root`; nur `OPENWEB_DATA_DIR` ist für den Dienst
    beschreibbar. Node-Wartungsbefehle laufen als Dienstbenutzer, `git` ohne `safe.directory`/Hooks.

---

## 7. Code-Konventionen

- **Sprache:** Deutsch für UI-Texte, Kommentare, Logs und Doku. Besucher-Texte zusätzlich Englisch über die
  Wörterbücher in `public/js/i18n.js` bzw. `lib/i18n.js` (Abschnitt 5, „Sprachen“). Code-Kommentare verwenden
  traditionell Umschreibungen (`ae/oe/ue`), UI-Texte echte Umlaute.
- Bestehenden Stil übernehmen: 2 Leerzeichen, Semikolons, `'use strict'`-IIFEs im Frontend,
  CommonJS (`require`) im Backend, API-Antworten immer `{ ok: true, data }` bzw.
  `{ ok: false, error }`.
- Frontend ruft das Backend **nur** über `window.api` (`public/js/api-client.js`) auf.
- **Design: Material 3 + Themes.** Farben nur über die M3-Farbrollen (`--md-primary`,
  `--md-surface-container-*`, `--md-on-surface-variant`, `--md-outline` …), Flächen/Materialien über
  die `--ow-*`-Tokens (`--ow-card-bg`, `--ow-tile-bg`, `--ow-overlay-bg`, `--ow-btn-radius` …) – keine
  festen Hex-Werte in Komponenten oder JavaScript. Standard „Dunkel“ steht unter `:root` in
  `public/styles.css` (öffentliche Seiten) und `public/css/admin.css` (Admin + Login); alle weiteren
  Themes (Midnight, Sunset, Hell `light`) nur in
  `public/css/themes.css` als `:root[data-theme="…"]`. `setup.html` hat eigene Inline-Styles.
  **Neues Theme:** Block in `css/themes.css` (+ Farbfeld `.theme-swatch[data-swatch]`), Eintrag in
  `THEMES` in `public/js/theme-init.js` und in `validateTheme()` (`lib/validators.js`). Neue
  Komponenten nutzen die `--ow-*`-Tokens. Profilkopf und Farbfelder in allen vier Designs prüfen.
- **Theme-Ablauf:** `data-theme` sitzt auf `<html>`. `js/theme-init.js` (synchron im `<head>`, alle
  Seiten mit `styles.css`/`admin.css`; Admin/Login mit `data-scope="admin"`) setzt die gespeicherte
  Wahl vor dem ersten Zeichnen (`localStorage` `openweb-theme` bzw. `openweb-admin-theme`) und stellt
  `window.OpenWebThemes` bereit (Liste, `choose()`, `current()`). Die Startseite bekommt vom Server
  `data-default-theme`/`data-theme` aus `profile.theme` (Admin > Profil > Standard-Design) und
  `data-visitor-theme="0"`, wenn `allow_visitor_theme` aus ist – dann gilt nur das Standard-Design.
  Formen über `--md-shape-*`, Hover/Pressed über State Layer (`::before`, 8 %/12 %), Bewegung über
  `--md-ease*`/`--md-dur-*`. Die alten Variablen (`--neon-*`, `--text-dim`, `--bg-*` …) sind nur
  noch Aliase für ältere Unterseiten und sollen in neuem Code nicht mehr verwendet werden.
- **Admin-Design-System (`public/css/admin-ds.css` + `public/js/admin-ui.js`, ab v4.0.0):** gilt nur fuer
  `admin.html` und `login.html`, nie fuer die Startseite oder andere oeffentliche Seiten. Wird nach
  `admin.css`/`themes.css` geladen. Zentrale Tokens `--ds-*` unter `:root` (Flaechen, Rahmen, Text, Akzent,
  Status + Soft-Varianten 15–18 %, Radien, Hoehen, Schriftgroessen, Seitenleistenbreite). Fuer „Dunkel“ werden
  die M3-/`--ow-*`-Variablen unter `:root:not([data-theme]):not(.ow-raw-tokens)` auf die DS-Werte gelegt;
  andere Themes leiten `--ds-*` in `:root[data-theme]` aus ihren M3-Farben ab. Keine Schatten, keine
  Verlaeufe (ausser Logo), einheitliche Radien – neue Admin-Komponenten nur ueber `--ds-*` bzw. M3-Rollen.
  **`.ow-raw-tokens`:** `readThemeTokens()` (OG-Vorschaubild) setzt die Klasse kurz auf `<html>`, damit die
  Original-Farben der oeffentlichen Themes gelesen werden – Selektoren mit Admin-Umfaerbungen muessen
  `:not(.ow-raw-tokens)` behalten, sonst aendert sich das Vorschaubild.
  **Markup:** Bereiche in der Seitenleiste als `.side-btn[data-tab]` (Gruppen `.sb-group[data-group]`, Zustand
  `localStorage` `openweb-admin-nav`), Werkzeuge als `.side-link`; Unterzeile je Bereich in `SUBTITLES`
  (`admin-ui.js`). Eine `.card-block`, deren erstes Kind ein `<h3>` (oder `.monitor-head`) ist, wird
  automatisch einklappbar (Zustand `openweb-admin-cards`); Knoepfe/Links/Schalter im Kopf loesen kein
  Einklappen aus. Kennzahl-Symbole ueber `TILE_ICONS` (Beschriftung -> Symbol). Symbole kommen aus dem
  SVG-Sprite oben in `admin.html` (`<use href="#i-…">`, in `admin.js` per `lineIcon(name)`); Ueberschriften,
  Reiter und Knoepfe im Admin tragen **keine Emojis**. `onTabShown`/`admin-tab-change` bleiben unveraendert
  der Weg zum Nachladen.
- Zeilenenden: LF (per `.gitattributes` erzwungen). Keine BOMs (haben schon Migrationen zerstört).
- **Migrationen:** neue Datei `db/migrations/NNN_beschreibung.sql` mit nächster freier Nummer,
  idempotent schreiben (`IF NOT EXISTS`), bestehende Migrationen nie ändern.
- **Abhängigkeiten:** Nach Änderungen an `package.json` immer `npm install` ausführen und die
  aktualisierte `package-lock.json` mit committen (Docker nutzt `npm ci`, das sonst abbricht).
  Keine ungenutzten Pakete aufnehmen; neue Pakete vorher auf bekannte Sicherheitslücken prüfen.

---

## 8. Versionierung (automatisch)

Die Version folgt **Semantic Versioning** und steht an vier Stellen, die immer synchron sein müssen:
`package.json`, `package-lock.json`, `public/sw.js` (`CACHE_NAME` – erzwingt neuen Offline-Cache)
und der Footer in `public/index.html`.

- **Automatisch:** Der Pre-Commit-Hook `.githooks/pre-commit` erhöht bei **jedem Commit mit
  Code-Änderungen** die Patch-Version (z. B. 3.0.5 → 3.0.6) an allen Stellen und nimmt die Dateien
  mit in den Commit. Reine Doku-Commits (`*.md`, `LICENSE`, `screenshots/`, `.github/`) erhöhen nicht.
- **Aktivierung (einmalig pro Klon):** `git config core.hooksPath .githooks` (bzw. `npm run hooks:install`).
- **Neue Features / Breaking Changes:** vor dem Commit `npm run version:minor` bzw.
  `version:major` ausführen (oder `sh scripts/bump-version.sh minor`) und die Dateien stagen – der
  Hook erkennt die bereits geänderte Version und erhöht nicht doppelt.
- **Überspringen** (z. B. bei `git commit --amend`): `SKIP_VERSION_BUMP=1 git commit …`
- Hat eine Versionsdatei nicht gestagte Änderungen, bricht der Hook mit Hinweis ab.
- **Für KI-Agenten:** Version nie manuell in einzelnen Dateien ändern, sondern immer über
  `scripts/bump-version.sh`. Wird ohne Commit gearbeitet, nach Abschluss einer Code-Änderung
  `sh scripts/bump-version.sh patch` ausführen – aber nur einmal pro zusammenhängender Änderung.
- **Abschluss-Checkliste für KI-Agenten** (vor der Rückmeldung an den Nutzer):
  1. Changelog-Eintrag in `public/changelog.html` angelegt bzw. erweitert (siehe unten)?
  2. `AGENTS.md` angepasst, falls sich Aufbau, Regeln, Befehle oder Abläufe geändert haben?
  3. Nach `package.json`-Änderungen `npm install` + `npm audit` ausgeführt?

### Changelog (Pflicht)

**Jede Änderung, die Nutzer, Admins oder den Betrieb betrifft** (Features, Fehlerbehebungen,
Design, Sicherheit, Installation/Updates), wird im **selben Commit** in `public/changelog.html`
eingetragen – nicht nur größere Releases. Ausgenommen sind nur reine interne Refactorings ohne
sichtbare Wirkung und reine Doku-Änderungen.

- Neuester Eintrag **ganz oben** (direkt unter `<div class="changelog-list" lang="de">`), ältere bleiben stehen.
- Format:
  ```html
  <div class="changelog-entry">
    <h2>JJJJ-MM-TT — OpenWeb vX.Y.Z (Kurztitel)</h2>
    <ul>
      <li><strong>Bereich:</strong> Was sich für Nutzer ändert – verständlich, ohne Code-Details.</li>
    </ul>
  </div>
  ```
- Versionsnummer = die Version **nach** dem Commit (der Hook erhöht die Patch-Version; aktuelle
  Version + 1 bei der letzten Stelle). Mehrere zusammengehörige Commits dürfen einen gemeinsamen
  Eintrag mit Versionsbereich haben (`v3.0.6 – v3.0.8`); dann den bestehenden Eintrag erweitern
  statt einen neuen anzulegen.
- Sprache Deutsch mit echten Umlauten, sachlich formulieren („funktioniert jetzt“ statt
  „funktioniert wieder“, wenn es vorher nie funktioniert hat). Sicherheitslücken so beschreiben,
  dass keine Anleitung zum Ausnutzen entsteht.
- Einträge, die älter als die aktuelle Major-/Minor-Reihe sind, können in den
  `<details>`-Block „Ältere Änderungen“ verschoben werden.

---

## 9. Git-Konventionen

- Commit-Nachrichten im Stil **Conventional Commits** auf Englisch:
  `feat: …`, `fix: …`, `style: …`, `docs: …`, `chore: …`, `refactor: …`, `security: …`
- Nicht direkt auf `main` experimentieren; nur committen/pushen, wenn ausdrücklich gewünscht.
- Keine Secrets, `.env`, Backups, Screenshots oder temporären Hilfsdateien committen.

---

## 10. Bekannte Einschränkungen & offene Punkte

- Die Tests in `test/` decken nur einen Teil der Funktionen ab. Für Integrationstests weiterhin eine separate Testdatenbank verwenden.
- **Docker + Web-Setup (nicht produktiv genutzt):** Der Setup-Assistent schreibt die `.env` in den
  Container (nicht persistent), während `env_file: .env` Platzhalter aus `.env.example` mitliefert.
  Für Docker die `.env` vorab vollständig ausfüllen (`SESSION_SECRET`, `NAVIDROME_ENCRYPTION_KEY`, …).
- Beim passwortlosen WebAuthn-Login verraten die Antworten, ob eine E-Mail existiert
  (bewusster Kompromiss des „nur E-Mail + Security Key“-Logins).
- Admin-Zugang ist auf einen Benutzer ausgelegt (kein Rollenmodell).
- API-Keys werden ueber einen SHA-256-Index gesucht (`api_keys.key_lookup`, Migration 018); Alt-Keys
  erhalten den Wert beim ersten erfolgreichen Abruf.
- Fehlversuche bei Passwort/TOTP werden zusaetzlich pro Konto gezaehlt: TOTP wird fuer das Konto
  gesperrt (Passkey-Login bleibt), beim Passwort gibt es nur einen Alarm (keine Konto-Sperre, damit
  niemand den Admin anonym aussperren kann).
- Größere Major-Updates von Abhängigkeiten (Express 5, Helmet 8, express-rate-limit 8,
  @simplewebauthn 14, dotenv 17+) sind bewusst noch nicht durchgeführt – jeweils mit Tests migrieren.
