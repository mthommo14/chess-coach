#!/usr/bin/env bash
# Puts the hosted copy of Chess Coach on Vercel, as a preview unless told otherwise. README.md has the setup.
#   --production   replace the live site, after a preview has been looked at
#   --dry-run      put the site together and build it here the way Vercel does, and send nothing
#   --settings     send the settings in .env to Vercel first, as secrets that cannot be read back
#   --settings-only  send the settings and stop
# Reads from .env, or from the environment: CHESS_COACH_VERCEL_SCOPE (the Vercel team), and, if they are not the
# usual ones, CHESS_COACH_VERCEL_PROJECT (chessbrain) and CHESS_COACH_VERCEL_REGION (near the Supabase project).
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
staging="$root/.scratch_deploy"
target=preview
send=no
dry=no
only_settings=no
for option in "$@"; do
  case "$option" in
    --production) target=production ;;
    --settings) send=yes ;;
    --settings-only) send=yes only_settings=yes ;;
    --dry-run) dry=yes ;;
    *) echo "Unknown option: $option" >&2 && exit 1 ;;
  esac
done

fail() {
  echo "$1" >&2
  exit 1
}

# One setting: from the environment, or else from .env, without running anything in that file.
setting() {
  local value="${!1:-}"
  if [ -z "$value" ] && [ -f "$root/.env" ]; then
    value="$(sed -n "s/^$1=//p" "$root/.env" | tail -n 1 | sed -e "s/^\"\(.*\)\"$/\1/" -e "s/^'\(.*\)'$/\1/")"
  fi
  printf '%s' "$value"
}

player() {
  [ -f "$root/.local/player.json" ] || return 0
  python3 -c 'import json, sys; print(json.load(open(sys.argv[1], encoding="utf-8-sig")).get(sys.argv[2]) or "", end="")' \
    "$root/.local/player.json" "$1"
}

# The players besides the usual one: who they are. The rest is published with their games. Nothing when there are none.
more_players() {
  setting CHESS_COACH_MORE_PLAYERS | python3 -c '
import json, pathlib, sys
text, file = sys.stdin.read().strip(), pathlib.Path(sys.argv[1])
if not text and file.exists():
    text = file.read_text(encoding="utf-8-sig")
players = json.loads(text or "[]")
if players:
    print(json.dumps([{k: p.get(k) for k in ("id", "username", "name")} for p in players]), end="")' "$root/.local/players.json"
}

for tool in vercel npx python3; do command -v "$tool" >/dev/null || fail "$tool was not found."; done
stockfish="$root/engine/node_modules/stockfish/bin"
[ -f "$stockfish/stockfish-19-lite-single.js" ] || fail "Stockfish is missing. Run 'npm ci' in $root/engine."
[ -d "$root/app/node_modules/expo" ] || fail "The app's packages are missing. Run 'npm ci' in $root/app."
scope="$(setting CHESS_COACH_VERCEL_SCOPE)"
[ -n "$scope" ] || fail "Set CHESS_COACH_VERCEL_SCOPE in $root/.env to your Vercel team."
project="$(setting CHESS_COACH_VERCEL_PROJECT)"
project="${project:-chessbrain}"
region="$(setting CHESS_COACH_VERCEL_REGION)"

# Everything that is uploaded is named here, so nothing else in the repository can be, .env above all.
echo "Putting the site together."
mkdir -p "$staging"
find "$staging" -mindepth 1 -maxdepth 1 ! -name .vercel -exec rm -rf {} +
cp "$root"/hosting/{app.py,trim.py,pyproject.toml,uv.lock,vercel.json} "$staging/"
mkdir -p "$staging/engine/src" "$staging/stockfish" "$staging/third_party"
cp -R "$root/engine/src/chess_coach" "$staging/engine/src/"
cp -R "$root/third_party/lichess-puzzler-tagger" "$staging/third_party/"
cp -R "$root/ai-games" "$staging/"
# Not under node_modules, which Vercel leaves out of the program it packs.
cp "$stockfish"/stockfish-19-lite-single.{js,wasm} "$stockfish/../Copying.txt" "$staging/stockfish/"
# What the site shows at /notices.txt.
cp "$root/LICENSE" "$root/app/THIRD_PARTY_NOTICES.md" "$root/app/public/fonts/schibsted-grotesk-OFL.txt" "$staging/"
# With where the source code is, which its licence owes to whoever uses the site.
repository="$(git -C "$root" remote get-url origin | sed -E 's#^git@([^:]+):#https://\1/#; s#//[^/@]*@#//#; s#\.git$##')"
{
  printf 'The source code of this copy: %s/tree/%s\n\n' "$repository" "$(git -C "$root" rev-parse HEAD)"
  cat "$root/NOTICE.md"
} >"$staging/NOTICE.md"
find "$staging" -name __pycache__ -type d -prune -exec rm -rf {} +
# Some of the web app's pictures are in folders with this name, which Vercel does not upload unless it is told to.
printf '%s\n' '!node_modules' '.vercel' >"$staging/.vercelignore"

echo "Building the web app. This takes a minute or two."
(cd "$root/app" && npx expo export --platform web --output-dir "$staging/public") >"$staging/build.log" 2>&1 ||
  fail "The build failed. See $staging/build.log."
rm "$staging/build.log"
# The mark that makes the page wait for the sign-in before it shows anything (app/src/api/site.ts).
sed -i.old 's/<html /<html data-hosted="yes" /' "$staging/public/index.html" && rm "$staging/public/index.html.old"
grep -q 'data-hosted="yes"' "$staging/public/index.html" || fail "The page could not be marked as hosted."

cd "$staging"
[ -f .vercel/project.json ] || vercel link --yes --scope "$scope" --project "$project" >/dev/null ||
  fail "There is no project $project yet. Create it: vercel project create $project --scope $scope"
rm -f .env.local # linking leaves a sign-in token for this computer in it

if [ "$dry" = yes ]; then
  echo "Building the site here."
  vercel build --yes --standalone --scope "$scope" --environment "$target"
  du -sh .vercel/output/functions/*.func .vercel/output/static
  exit
fi

if [ "$send" = yes ]; then
  echo "Sending the settings for $target."
  for name in SUPABASE_URL SUPABASE_SECRET_KEY SUPABASE_DB_HOST SUPABASE_DB_PASSWORD OPENROUTER_API_KEY RESEND_API_KEY ALLOWED_EMAIL \
    CHESS_COACH_USERNAME CHESS_COACH_PLAYER_NAME CHESS_COACH_MORE_PLAYERS CHESS_COACH_JEV CHESS_COACH_MEANING; do
    value="$(setting "$name")"
    [ "$name" != CHESS_COACH_USERNAME ] || value="${value:-$(player username)}"
    [ "$name" != CHESS_COACH_PLAYER_NAME ] || value="${value:-$(player name)}"
    [ "$name" != CHESS_COACH_MORE_PLAYERS ] || value="$(more_players)" || fail "The list of more players cannot be read."
    [ -n "$value" ] || [ "$name" != CHESS_COACH_MORE_PLAYERS ] || continue
    case "$name" in CHESS_COACH_JEV | CHESS_COACH_MEANING) value="${value:-0}" ;; esac # off is said, or they stay on
    [ -n "$value" ] || fail "$name is not set. Put it in $root/.env."
    # Over standard input, because other people on this computer can read a command line.
    printf '%s' "$value" | vercel env add "$name" --environment "$target" --sensitive --force --yes --scope "$scope" \
      >/dev/null 2>"$staging/.env-error" || fail "Vercel did not take $name."
    rm -f "$staging/.env-error"
    echo "  $name"
  done
fi

[ "$only_settings" = no ] || exit 0

echo "Deploying a $target."
vercel deploy --yes --scope "$scope" --environment "$target" ${region:+--regions "$region"}
