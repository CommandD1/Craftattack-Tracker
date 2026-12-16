#!/usr/bin/env bash
# Neue Version ohne Ausfall ausrollen (auf dem Server, im Live-Klon).
#
#   scripts/deploy.sh            git pull (CommandD1/Craftattack-Tracker main), bauen, umschalten, Tracker neu starten
#   scripts/deploy.sh --no-pull  nur bauen und umschalten
#   FRONT_RESTART=1 …            Cache-Server sicher neu starten (z. B. nach manuellem git pull)
#   NPM_CI=1 …                   Pakete neu installieren (geschieht von selbst, wenn sich package-lock.json ändert)
#   LOCAL_BUILD=1 …              selbst bauen statt den Build von GitHub Actions zu holen
#
# Gebaut wird normalerweise von GitHub Actions (.github/workflows/build.yml): beide Varianten (.next-a/.next-b, der
# Ordnername steckt im Build) liegen als next-a-<commit>.tgz / next-b-<commit>.tgz im Release „ci-build“. Dieses Skript
# lädt die passende herunter (öffentlich, ohne Token) und baut nur selbst, wenn der Build fehlschlägt oder ausbleibt.
#
# Gebaut wird in den gerade NICHT benutzten Ordner (.next-a / .next-b), während die alte Version weiterläuft.
# Danach steht der neue Ordner in .next-active, `.next` zeigt darauf (für den Tracker), und scripts/cached-server.mjs
# bekommt SIGUSR2: Es startet die neue Version daneben, wärmt sie vor und schaltet erst dann um.
# Schlägt der Build fehl, bleibt alles, wie es war.
set -euo pipefail

# Alles steht in main(): Bash liest das ganze Skript, bevor es läuft. Sonst würde `git pull`, der dieses Skript
# selbst ändert, mitten im Lauf andere Zeilen ausführen lassen.
main() {

LIVE="${ACTRACKER_LIVE:-$HOME/actracker-live}"
ENV_FILE="${ACTRACKER_ENV:-$HOME/.config/actracker/web.env}"
NODE="${NODE:-$HOME/.local/node/bin/node}"
URL="${ACTRACKER_URL:-https://craftattack.hiorcraft.tv}"
cd "$LIVE"

before="$(git rev-parse HEAD)"
if [[ "${1:-}" != "--no-pull" ]]; then
  git pull --ff-only
fi
# Hat sich der Cache-Server selbst geändert, braucht es einmal einen echten Neustart (kurzer Ausfall)
front_changed="${FRONT_RESTART:-}"
if ! git diff --quiet "$before" HEAD -- scripts/cached-server.mjs; then front_changed=1; fi
# Neue Paketversionen: einmal sauber installieren (laufende Prozesse haben ihre Module schon geladen; der Cache-Server
# startet danach ohnehin neu, damit nichts Altes und Neues gemischt läuft)
if ! git diff --quiet "$before" HEAD -- package-lock.json || [[ -n "${NPM_CI:-}" ]]; then
  echo "[deploy] package-lock.json geändert: npm ci"
  PATH="$(dirname "$NODE"):$PATH" npm ci --no-audit --no-fund > /tmp/actracker-npm.log 2>&1 || { tail -20 /tmp/actracker-npm.log; echo "[deploy] npm ci fehlgeschlagen, Abbruch"; exit 1; }
  front_changed=1
fi

active="$(cat .next-active 2>/dev/null || true)"
if [[ "$active" == ".next-a" ]]; then target=".next-b"; else target=".next-a"; fi
echo "[deploy] aktiv: ${active:-.next}, baue nach $target"

# Statische Dateien der Version, die gleich überschrieben wird, aufheben: Seiten, die Besucher noch offen haben,
# laden sie womöglich nach. Dateinamen enthalten einen Hash, Zusammenführen ist also gefahrlos. Nach 7 Tagen weg.
if [[ -d "$target/static" ]]; then
  mkdir -p .next-static-archive
  cp -rn "$target/static/." .next-static-archive/
fi
if [[ -d .next-static-archive ]]; then
  find .next-static-archive -type f -mtime +7 -delete
  find .next-static-archive -type d -empty -delete
fi
# Nur der ungenutzte Ordner wird geleert (fester Name, nie leer)
rm -rf -- "./$target"
# Erzeugte Typen älterer Builds verweisen auf gelöschte Seiten und lassen die Typprüfung scheitern; zur Laufzeit
# werden sie nicht gebraucht und beim Bauen neu erzeugt
rm -rf -- ./.next-a/types ./.next-b/types ./.next-schaetzung/types
start=$(date +%s)
REPO="${ACTRACKER_REPO:-CommandD1/Craftattack-Tracker}"
sha="$(git rev-parse HEAD)"
got=""
if [[ -z "${LOCAL_BUILD:-}" && -f .github/workflows/build.yml ]]; then
  name="${target#.}"
  tgz="/tmp/actracker-$name.tgz"
  echo "[deploy] hole Build von GitHub Actions ($name, ${sha:0:7})"
  for i in $(seq 1 90); do
    code="$(curl -sL -o "$tgz" -w '%{http_code}' --max-time 300 "https://github.com/$REPO/releases/download/ci-build/$name-$sha.tgz" || true)"
    if [[ "$code" == 200 ]]; then got=1; break; fi
    # Jede Minute: ist der Lauf fehlgeschlagen? Dann nicht weiter warten (öffentliche API, ohne Token)
    if (( i % 6 == 0 )); then
      concl="$(curl -s --max-time 20 "https://api.github.com/repos/$REPO/actions/workflows/build.yml/runs?head_sha=$sha&per_page=1" | grep -o '"conclusion": *"[a-z_]*"' | head -1 | grep -o '"[a-z_]*"$' | tr -d '"' || true)"
      if [[ -n "$concl" && "$concl" != success ]]; then echo "[deploy] GitHub-Build: $concl"; break; fi
    fi
    sleep 10
  done
  if [[ -n "$got" ]] && tar -xzf "$tgz" -C . && test -f "$target/BUILD_ID"; then
    echo "[deploy] Build von GitHub nach $(( $(date +%s) - start )) s geholt"
  else
    got=""
    rm -rf -- "./$target"
    echo "[deploy] kein Build von GitHub, baue selbst"
  fi
  rm -f -- "$tgz"
fi
if [[ -z "$got" ]]; then
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
  DEPLOY_ID="$(git rev-parse --short HEAD)-$start" NEXT_DIST_DIR="$target" NODE_ENV=production nice -n 10 "$NODE" node_modules/next/dist/bin/next build > "/tmp/actracker-build.log" 2>&1 || {
    tail -30 /tmp/actracker-build.log
    echo "[deploy] Build fehlgeschlagen, alte Version läuft weiter"
    exit 1
  }
  test -f "$target/BUILD_ID" || { echo "[deploy] kein BUILD_ID, Abbruch"; exit 1; }
  echo "[deploy] gebaut in $(( $(date +%s) - start )) s"
fi

echo "$target" > .next-active
# `.next` für den Tracker: Verweis auf die aktive Version (einmalig: alter echter Ordner wird beiseitegelegt)
if [[ -d .next && ! -L .next ]]; then mv .next .next-legacy; fi
ln -sfn "$target" .next.tmp && mv -T .next.tmp .next

pid="$(systemctl show -p MainPID --value actracker-web)"
if [[ "$pid" -gt 1 && -n "$front_changed" ]]; then
  kill "$pid"
  echo "[deploy] Cache-Server geändert: Website startet neu (einmalig kurzer Ausfall)"
elif [[ "$pid" -gt 1 ]]; then
  kill -USR2 "$pid"
  echo "[deploy] Website wechselt auf $target (läuft weiter, bis die neue Version bereit ist)"
fi

# Auf das Umschalten warten (die neue Version rendert vorher die zuletzt besuchten Seiten, bis zu 4 Min)
for _ in $(seq 1 120); do
  [[ -n "$front_changed" ]] && break
  if journalctl -u actracker-web --since "@$start" --no-pager 2>/dev/null | grep -q "Umgeschaltet auf $target"; then
    echo "[deploy] umgeschaltet"
    break
  fi
  sleep 3
done
# Nach einem echten Neustart ist der Seiten-Cache leer: die Hauptseiten einmal laden, bevor Besucher kommen
if [[ -n "$front_changed" ]]; then
  for _ in $(seq 1 60); do
    [[ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$URL/api/version")" == 200 ]] && break
    sleep 2
  done
  for path in / /spieler /bestenlisten /live /ereignisse /graph /verbindungen "/verbindungen?gruppen=1" "/verbindungen?ansicht=distanz" /zuschauer /statistik; do
    curl -s -o /dev/null --max-time 90 "$URL$path" || true
  done
  echo "[deploy] Hauptseiten vorgeladen"
fi
# Tracker erst danach neu starten: sein Start lädt alle Daten und bremst sonst das Vorrendern
if systemctl --user is-enabled actracker-tracker >/dev/null 2>&1; then
  systemctl --user restart actracker-tracker
  echo "[deploy] Tracker neu gestartet"
fi

code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 "$URL/")"
echo "[deploy] $URL → $code"
[[ -d .next-legacy ]] && rm -rf -- ./.next-legacy
exit 0
}
main "$@"
