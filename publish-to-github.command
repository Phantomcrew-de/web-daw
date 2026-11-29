#!/bin/bash
# =====================================================================
#  Phantomcrew Web DAW – auf GitHub hochladen, bauen und veröffentlichen
#
#  Doppelklick im Finder (Datei liegt im Ordner "web-daw").
#  Beim ersten Mal: Rechtsklick → "Öffnen", falls macOS nachfragt.
#
#  Ablauf:
#   1. prüft/installiert Werkzeuge (git, Node.js ≥ 22.12, GitHub CLI)
#   2. GitHub-Anmeldung (Browser)
#   3. npm install (erzeugt package-lock.json), Tests, Test-Build
#   4. Commit + Push auf main  → Workflow "Pages" veröffentlicht die Web-Version
#   5. GitHub Pages + private Sicherheitsmeldungen aktivieren
#   6. Versions-Tag pushen     → Workflow "Release" baut Win/Mac/Linux/Android
#   7. Fortschritt verfolgen und Links öffnen
# =====================================================================

set -Eeuo pipefail

REPO="${PCDAW_REPO:-Phantomcrew-de/web-daw}"
REMOTE_URL="${PCDAW_REMOTE:-https://github.com/${REPO}.git}"
BRANCH="main"

# ---------- Ausgabe ----------
if [ -t 1 ]; then
    B=$'\033[1m'; R=$'\033[31m'; G=$'\033[32m'; Y=$'\033[33m'; C=$'\033[36m'; N=$'\033[0m'
else
    B=""; R=""; G=""; Y=""; C=""; N=""
fi
step() { printf "\n${B}${C}▶ %s${N}\n" "$*"; }
ok()   { printf "${G}✔ %s${N}\n" "$*"; }
warn() { printf "${Y}⚠ %s${N}\n" "$*"; }
die()  { printf "\n${R}✖ %s${N}\n" "$*"; pause_end 1; }
ask()  { local q="$1" def="${2:-}" a; read -r -p "$q " a || true; echo "${a:-$def}"; }
yes_no() { local a; a=$(ask "$1 [j/N]" "n"); [[ "$a" =~ ^[jJyY] ]]; }
pause_end() {
    local code="${1:-0}"
    echo
    read -r -p "Fenster mit Enter schließen …" _ || true
    exit "$code"
}
trap 'die "Abbruch in Zeile $LINENO (Befehl: $BASH_COMMAND)"' ERR

# ---------- Projektordner finden ----------
cd "$(dirname "$0")"
if [ ! -f package.json ] && [ -f web-daw/package.json ]; then cd web-daw; fi
if [ ! -f package.json ] || ! grep -q '"phantomcrew-web-daw"' package.json; then
    die "Diese Datei muss im Ordner 'web-daw' liegen (neben package.json)."
fi
ROOT="$(pwd)"
LOG="$ROOT/publish.log"
exec > >(tee -a "$LOG") 2>&1
printf "${B}Phantomcrew Web DAW – Veröffentlichung${N}  (%s)\nOrdner: %s\nRepo:   %s\n" "$(date '+%d.%m.%Y %H:%M')" "$ROOT" "$REPO"

# ---------- 1. Werkzeuge ----------
step "Werkzeuge prüfen"
# Homebrew-Pfade (Apple Silicon / Intel) für Doppelklick-Start ergänzen
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"

need_brew() {
    if ! command -v brew >/dev/null 2>&1; then
        warn "Homebrew fehlt. Installation: https://brew.sh – danach dieses Skript erneut starten."
        warn "Alternativ manuell installieren: Node.js 22 LTS (nodejs.org) und GitHub CLI (cli.github.com)."
        die "Benötigte Werkzeuge fehlen."
    fi
}

if ! command -v git >/dev/null 2>&1; then
    warn "git fehlt – die Xcode Command Line Tools werden angefordert."
    xcode-select --install || true
    die "Nach Abschluss der Installation dieses Skript erneut starten."
fi
ok "git $(git --version | awk '{print $3}')"

node_ok() {
    command -v node >/dev/null 2>&1 || return 1
    node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=12)?0:1)'
}
if ! node_ok; then
    warn "Node.js ≥ 22.12 fehlt."
    need_brew
    if yes_no "Node.js 22 per Homebrew installieren?"; then
        brew install node@22
        brew link --overwrite --force node@22 || true
        export PATH="$(brew --prefix node@22)/bin:$PATH"
    fi
    node_ok || die "Node.js ≥ 22.12 wird benötigt."
fi
ok "node $(node -v), npm $(npm -v)"

if ! command -v gh >/dev/null 2>&1; then
    warn "GitHub CLI (gh) fehlt."
    need_brew
    if yes_no "GitHub CLI per Homebrew installieren?"; then brew install gh; fi
    command -v gh >/dev/null 2>&1 || die "GitHub CLI wird benötigt."
fi
ok "gh $(gh --version | head -n1 | awk '{print $3}')"

# ---------- 2. Anmeldung ----------
step "GitHub-Anmeldung"
if ! gh auth status >/dev/null 2>&1; then
    echo "Es öffnet sich der Browser zur Anmeldung bei GitHub."
    gh auth login --hostname github.com --git-protocol https --web --scopes "repo,workflow"
fi
gh auth setup-git >/dev/null 2>&1 || true
GH_USER="$(gh api user -q .login)"
ok "angemeldet als $GH_USER"

if gh repo view "$REPO" >/dev/null 2>&1; then
    ok "Repository $REPO gefunden"
    PUSH_PERM="$(gh api "repos/$REPO" -q .permissions.push 2>/dev/null || echo false)"
    [ "$PUSH_PERM" = "true" ] || die "Dein Konto ($GH_USER) hat keine Schreibrechte auf $REPO."
else
    warn "Repository $REPO existiert noch nicht (oder kein Zugriff)."
    if yes_no "Jetzt als öffentliches Repository anlegen? (nötig für kostenlose GitHub Pages)"; then
        gh repo create "$REPO" --public --description "Phantomcrew Web DAW – Mehrspur-Audio-Editor"
    else
        die "Ohne Repository geht es nicht weiter."
    fi
fi

# ---------- 3. Abhängigkeiten, Tests, Build ----------
step "Abhängigkeiten installieren (erzeugt package-lock.json)"
# Electron-/Browser-Binaries werden lokal nicht gebraucht – GitHub baut die Apps
export ELECTRON_SKIP_BINARY_DOWNLOAD=1 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
npm install --no-fund --no-audit
[ -f package-lock.json ] || die "package-lock.json wurde nicht erzeugt."
ok "Abhängigkeiten installiert"

step "Sicherheitsprüfung der Abhängigkeiten"
if ! npm audit --omit=dev --audit-level=high; then
    warn "npm audit meldet Schwachstellen in Laufzeit-Abhängigkeiten."
    yes_no "Trotzdem fortfahren?" || die "Abgebrochen."
fi

step "Tests und Test-Build"
npm test
npm run build -- --strict
ok "Tests grün, Build in dist/ erzeugt"
echo "  Für FTP/eigenen Webserver: Inhalt von dist/web hochladen (oder dist/Phantomcrew-WebDAW-web.zip entpacken)."

# ---------- Version ----------
step "Version festlegen"
PKG_VERSION="$(node -p 'require("./package.json").version')"
git ls-remote --tags "$REMOTE_URL" >/tmp/pcdaw_tags.txt 2>/dev/null || true
VERSION="$PKG_VERSION"
while grep -q "refs/tags/v${VERSION}$" /tmp/pcdaw_tags.txt 2>/dev/null; do
    VERSION="$(node -e 'const v=process.argv[1].split(".").map(Number);v[2]++;console.log(v.join("."))' "$VERSION")"
done
VERSION="$(ask "Welche Version veröffentlichen? [Enter = $VERSION]" "$VERSION")"
VERSION="${VERSION#v}"
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "Ungültige Version '$VERSION' (Format 1.2.3)."
if grep -q "refs/tags/v${VERSION}$" /tmp/pcdaw_tags.txt 2>/dev/null; then die "Tag v$VERSION existiert bereits auf GitHub."; fi
if [ "$VERSION" != "$PKG_VERSION" ]; then
    npm version "$VERSION" --no-git-tag-version --allow-same-version >/dev/null
fi
ok "Version $VERSION"

# ---------- 4. Git ----------
step "Git-Repository vorbereiten"
if [ ! -d .git ]; then
    git init -q -b "$BRANCH"
    ok "lokales Repository angelegt"
fi
if git remote get-url origin >/dev/null 2>&1; then
    git remote set-url origin "$REMOTE_URL"
else
    git remote add origin "$REMOTE_URL"
fi
git config user.name >/dev/null 2>&1 || git config user.name "$GH_USER"
git config user.email >/dev/null 2>&1 || git config user.email "${GH_USER}@users.noreply.github.com"

git fetch -q origin || true
if git rev-parse -q --verify "origin/$BRANCH" >/dev/null; then
    if ! git rev-parse -q --verify HEAD >/dev/null; then
        # Neuer lokaler Stand auf bestehende GitHub-Historie setzen (Historie bleibt erhalten)
        # Index = Stand auf GitHub, Arbeitsordner bleibt unverändert → "git add -A" zeigt echte Unterschiede
        git reset -q "origin/$BRANCH"
        ok "an bestehende Historie von $REPO angehängt"
    fi
fi
CURRENT_BRANCH="$(git symbolic-ref --short HEAD 2>/dev/null || echo "")"
if [ "$CURRENT_BRANCH" != "$BRANCH" ]; then
    git checkout -q "$BRANCH" 2>/dev/null || git checkout -q -b "$BRANCH"
fi

# Schutz: keine Geheimnisse committen
SECRET_HITS="$(git ls-files --others --cached --exclude-standard | grep -Ei '(\.env$|\.keystore$|\.jks$|\.p12$|\.pem$|id_rsa|credentials)' || true)"
[ -z "$SECRET_HITS" ] || die "Mögliche Geheimnisse im Ordner – bitte entfernen:\n$SECRET_HITS"

git add -A
echo
echo "${B}Änderungen gegenüber GitHub:${N}"
git status --short | head -n 60
TOTAL="$(git status --short | wc -l | tr -d ' ')"
[ "$TOTAL" -le 60 ] || echo "… insgesamt $TOTAL Dateien"
if git status --short | grep -q '^D '; then
    warn "Dateien mit 'D' werden im Repository gelöscht (z. B. die alte Single-HTML)."
fi
yes_no "Diese Änderungen committen und auf '$BRANCH' hochladen?" || die "Abgebrochen – nichts hochgeladen."

if ! git diff --cached --quiet; then
    git commit -q -m "Phantomcrew Web DAW v$VERSION

- Modulare Web-Version (ES-Module), virtualisierte Timeline für lange Aufnahmen
- Electron-Apps (Windows/macOS/Linux) und Android-App (Capacitor)
- Download-Seite, Sicherheits-/DSGVO-Review, SBOM, CI/CD"
    ok "Commit erstellt"
else
    ok "keine neuen Änderungen"
fi

step "Hochladen nach GitHub ($BRANCH)"
if ! git push -u origin "$BRANCH"; then
    warn "Push wurde abgelehnt (GitHub hat neuere Commits)."
    if yes_no "Zuerst die GitHub-Änderungen einspielen (rebase) und erneut pushen?"; then
        git pull --rebase origin "$BRANCH"
        git push -u origin "$BRANCH"
    else
        die "Abgebrochen."
    fi
fi
ok "Code ist auf GitHub"

# ---------- 5. Repository-Einstellungen ----------
step "GitHub Pages und Sicherheitsmeldungen aktivieren"
if gh api "repos/$REPO/pages" >/dev/null 2>&1; then
    gh api -X PUT "repos/$REPO/pages" -f build_type=workflow >/dev/null 2>&1 && ok "Pages nutzt GitHub Actions" || warn "Pages-Einstellung bitte prüfen (Settings → Pages → Source: GitHub Actions)"
else
    gh api -X POST "repos/$REPO/pages" -f build_type=workflow >/dev/null 2>&1 && ok "GitHub Pages aktiviert" || warn "Pages konnte nicht aktiviert werden (Settings → Pages → Source: GitHub Actions)"
fi
gh api -X PUT "repos/$REPO/private-vulnerability-reporting" >/dev/null 2>&1 && ok "private Sicherheitsmeldungen aktiviert" || warn "Private Vulnerability Reporting bitte manuell aktivieren (Settings → Security)"

# main vor Löschen und Force-Push schützen (blockiert normale Pushes dieses Skripts nicht)
if gh api "repos/$REPO/rulesets" -q '.[].name' 2>/dev/null | grep -qx "main schützen"; then
    ok "Branch-Schutz für $BRANCH aktiv"
else
    if printf '%s' '{"name":"main schützen","target":"branch","enforcement":"active",
      "conditions":{"ref_name":{"include":["~DEFAULT_BRANCH"],"exclude":[]}},
      "rules":[{"type":"deletion"},{"type":"non_fast_forward"}]}' \
      | gh api -X POST "repos/$REPO/rulesets" --input - >/dev/null 2>&1; then
        ok "Branch-Schutz angelegt (kein Löschen, kein Force-Push)"
    else
        warn "Branch-Schutz nicht möglich – bei privaten Repos braucht GitHub dafür einen Pro-Plan."
    fi
fi

# Pages-Lauf für diesen Push neu anstoßen (falls der erste vor der Aktivierung lief)
sleep 3
gh workflow run pages.yml --ref "$BRANCH" >/dev/null 2>&1 || true

# ---------- 6. Release ----------
step "Release v$VERSION starten"
echo "Der Workflow baut jetzt auf GitHub: Windows (.exe), macOS (.dmg), Linux (.AppImage), Android (.apk)."
if ! gh secret list -R "$REPO" 2>/dev/null | grep -q "ANDROID_KEYSTORE_BASE64"; then
    warn "Kein Android-Keystore hinterlegt → APK wird Debug-signiert (funktioniert, aber nicht für den Play Store)."
fi
if ! gh secret list -R "$REPO" 2>/dev/null | grep -qE "MAC_CSC_LINK|WIN_CSC_LINK"; then
    warn "Keine Code-Signing-Zertifikate → Windows/macOS fragen beim ersten Start nach (siehe Download-Seite)."
fi
if yes_no "Tag v$VERSION jetzt pushen und Builds starten?"; then
    if git rev-parse -q --verify "refs/tags/v$VERSION" >/dev/null; then git tag -d "v$VERSION" >/dev/null; fi
    git tag -a "v$VERSION" -m "Phantomcrew Web DAW v$VERSION"
    git push origin "v$VERSION"
    ok "Tag v$VERSION gepusht"
else
    warn "Release übersprungen. Später starten mit:  git tag v$VERSION && git push origin v$VERSION"
    pause_end 0
fi

# ---------- 7. Verfolgen ----------
step "Build-Fortschritt"
RUN_ID=""
for _ in $(seq 1 20); do
    RUN_ID="$(gh run list -R "$REPO" --workflow release.yml --event push --limit 5 \
        --json databaseId,headBranch -q ".[] | select(.headBranch==\"v$VERSION\") | .databaseId" 2>/dev/null | head -n1 || true)"
    [ -n "$RUN_ID" ] && break
    sleep 3
done

if [ -n "$RUN_ID" ]; then
    echo "Live-Ansicht: https://github.com/$REPO/actions/runs/$RUN_ID"
    echo "(Dauert ca. 15–30 Minuten. Dieses Fenster kann offen bleiben oder geschlossen werden.)"
    if gh run watch "$RUN_ID" -R "$REPO" --interval 20 --exit-status; then
        ok "Release v$VERSION ist fertig"
        open "https://github.com/$REPO/releases/tag/v$VERSION" || true
    else
        warn "Der Release-Build ist fehlgeschlagen."
        FAIL_LOG="$ROOT/publish-failed.log"
        : > "$FAIL_LOG"
        FAILED_JOBS="$(gh run view "$RUN_ID" -R "$REPO" --json jobs \
            -q '.jobs[] | select(.conclusion=="failure") | "\(.databaseId)\t\(.name)"' 2>/dev/null || true)"
        while IFS=$'\t' read -r JOB_ID JOB_NAME; do
            [ -n "$JOB_ID" ] || continue
            printf "\n${B}${R}── Fehlgeschlagen: %s ──${N}\n" "$JOB_NAME"
            gh run view -R "$REPO" --job "$JOB_ID" --log-failed > /tmp/pcdaw_job.log 2>/dev/null || true
            { printf "===== %s =====\n" "$JOB_NAME"; cat /tmp/pcdaw_job.log; echo; } >> "$FAIL_LOG"
            # Lizenztexte u. Ä. ausblenden, nur die letzten relevanten Zeilen zeigen
            cut -f3- /tmp/pcdaw_job.log | sed -E 's/^[0-9T:.-]+Z //' | grep -v '^\s*$' | tail -n 35
        done <<< "$FAILED_JOBS"
        echo
        warn "Vollständige Fehler-Logs: $FAIL_LOG  (diese Datei kannst du mir schicken)"
        open "https://github.com/$REPO/actions/runs/$RUN_ID" || true
        pause_end 1
    fi
else
    warn "Workflow-Lauf noch nicht sichtbar – bitte unter https://github.com/$REPO/actions prüfen."
fi

PAGES_URL="$(gh api "repos/$REPO/pages" -q .html_url 2>/dev/null || true)"
echo
ok "Fertig!"
echo "  Release:        https://github.com/$REPO/releases/latest"
[ -n "$PAGES_URL" ] && echo "  Web-Version:    ${PAGES_URL}" && echo "  Download-Seite: ${PAGES_URL}download.html"
echo "  Protokoll:      $LOG"
[ -n "$PAGES_URL" ] && open "${PAGES_URL}download.html" || true
pause_end 0
