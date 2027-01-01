#!/usr/bin/env bash
# Puts the hosted copy of Chess Coach on Vercel, as a preview unless told otherwise. README.md has the setup.
#   --production   replace the live site, after a preview has been looked at; only from a commit that is on origin,
#                  with nothing left uncommitted, because the site's notice links to it
#   --dry-run      put the site together and build it here the way Vercel does, and send nothing
#   --settings     send the settings to Vercel first, as secrets that cannot be read back
#   --settings-only  send the settings and stop
#   --stage FOLDER   lay the site out in this new folder, without the web app, and stop: nothing is built or sent
# Reads from the environment, or else from .env: CHESS_COACH_VERCEL_SCOPE (the Vercel team), and, if they are not the
# usual ones, CHESS_COACH_VERCEL_PROJECT (chessbrain) and CHESS_COACH_VERCEL_REGION (near the Supabase project).
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
staging="$root/.scratch_deploy"
target=preview
send=no
dry=no
only_settings=no
only_stage=no

fail() {
  echo "$1" >&2
  exit 1
}

while [ $# -gt 0 ]; do
  case "$1" in
    --production) target=production ;;
    --settings) send=yes ;;
    --settings-only) send=yes only_settings=yes ;;
    --dry-run) dry=yes ;;
    --stage)
      [ $# -gt 1 ] || fail "--stage needs a folder."
      # Laying out starts by emptying the folder, so it must not be one that holds something.
      [ -z "$(ls -A "$2" 2>/dev/null)" ] || fail "$2 is not empty. Name a new folder."
      mkdir -p "$2"
      staging="$(cd "$2" && pwd)"
      only_stage=yes
      shift
      ;;
    *) fail "Unknown option: $1" ;;
  esac
  shift
done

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

# The players besides the usual one: who they are. The rest is published with their games. With none it is an empty
# list, which is sent too: Vercel keeps a setting that is not sent again, and the site would go on showing them.
more_players() {
  setting CHESS_COACH_MORE_PLAYERS | python3 -c '
import json, pathlib, sys
text, file = sys.stdin.read().strip(), pathlib.Path(sys.argv[1])
if not text and file.exists():
    text = file.read_text(encoding="utf-8-sig")
players = json.loads(text or "[]")
print(json.dumps([{k: p.get(k) for k in ("id", "username", "name")} for p in players]), end="")' "$root/.local/players.json"
}

# Why the commit that the site's notice links to is not all of what is sent, or not where others can read it.
# Nothing when it is. It asks only this computer, so a push that origin has since lost is not seen.
not_published() {
  if [ -n "$(git -C "$root" status --porcelain)" ]; then
    echo "there are changes that are not committed"
  elif [ -z "$(git -C "$root" branch -r --contains HEAD --list 'origin/*')" ]; then
    echo "the last commit is not on origin"
  fi
}

# Asked before anything is put together. The site's empty tables are made with the pipeline's packages.
command -v uv >/dev/null || fail "uv was not found."
stockfish="$root/engine/node_modules/stockfish/bin"
[ -f "$stockfish/stockfish-19-lite-single.js" ] || fail "Stockfish is missing. Run 'npm ci' in $root/engine."
if [ "$only_stage" = no ]; then
  for tool in vercel npm python3; do command -v "$tool" >/dev/null || fail "$tool was not found."; done
  [ -d "$root/app/node_modules/expo" ] || fail "The app's packages are missing. Run 'npm ci' in $root/app."
  scope="$(setting CHESS_COACH_VERCEL_SCOPE)"
  [ -n "$scope" ] || fail "Set CHESS_COACH_VERCEL_SCOPE in $root/.env to your Vercel team."
  project="$(setting CHESS_COACH_VERCEL_PROJECT)"
  project="${project:-chessbrain}"
  region="$(setting CHESS_COACH_VERCEL_REGION)"
fi

if [ "$only_settings" = no ]; then
  unpublished="$(not_published)"
  if [ -n "$unpublished" ] && [ "$target" = production ] && [ "$dry" = no ] && [ "$only_stage" = no ]; then
    fail "The live site is not replaced, because $unpublished. Its notice links to the commit it is made from, so commit and push first."
  fi
  [ -z "$unpublished" ] || echo "Mind that $unpublished, and the site's notice links to the last commit." >&2
fi

# Everything that is uploaded is named here, so nothing else in the repository can be, .env above all.
echo "Putting the site together."
mkdir -p "$staging"
find "$staging" -mindepth 1 -maxdepth 1 ! -name .vercel -exec rm -rf {} +
cp "$root"/hosting/{app.py,trim.py,pyproject.toml,uv.lock,vercel.json} "$staging/"
mkdir -p "$staging/engine/src" "$staging/stockfish" "$staging/third_party"
cp -R "$root/engine/src/chess_coach" "$staging/engine/src/"
# What `build.py` begins the name of this version with.
git -C "$root" rev-parse HEAD >"$staging/engine/src/chess_coach/commit.txt"
cp -R "$root/third_party/lichess-puzzler-tagger" "$staging/third_party/"
cp -R "$root/ai-games" "$staging/"
# Not under node_modules, which Vercel leaves out of the program it packs.
cp "$stockfish"/stockfish-19-lite-single.{js,wasm} "$stockfish/../Copying.txt" "$staging/stockfish/"
# The tables with nothing in them, for a player whose first games are not there yet (`db.empty_db`). They are made here
# every time, by the code that goes along with them.
(cd "$root/engine" && uv run --frozen python -m chess_coach.db "$staging/empty.duckdb") ||
  fail "The empty tables could not be made."
# What the site shows at /notices.txt.
cp "$root/LICENSE" "$root/app/THIRD_PARTY_NOTICES.md" "$root/app/public/fonts/commissioner-OFL.txt" "$staging/"
# With where the source code is, which its licence owes to whoever uses the site.
repository="$(git -C "$root" remote get-url origin | sed -E 's#^git@([^:]+):#https://\1/#; s#//[^/@]*@#//#; s#\.git$##')"
{
  printf 'The source code of this copy: %s/tree/%s\n\n' "$repository" "$(git -C "$root" rev-parse HEAD)"
  cat "$root/NOTICE.md"
} >"$staging/NOTICE.md"
find "$staging" -name __pycache__ -type d -prune -exec rm -rf {} +
# Some of the web app's pictures are in folders with this name, which Vercel does not upload unless it is told to.
printf '%s\n' '!node_modules' '.vercel' >"$staging/.vercelignore"

if [ "$only_stage" = yes ]; then
  echo "The site is laid out in $staging, without the web app."
  exit 0
fi

echo "Building the web app. This takes a minute or two."
(cd "$root/app" && npm run build:web -- "$staging/public") >"$staging/build.log" 2>&1 ||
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
  if [ "$(setting CHESS_COACH_SIGN_UP)" = open ]; then
    case "$(setting CHESS_COACH_MAIL_FROM)" in
      "" | *resend.dev*) fail "Resend's shared sender reaches only you. Set CHESS_COACH_MAIL_FROM to an address on your own domain before you open the site." ;;
    esac
    [[ "$(setting CHESS_COACH_MAIL_REPLY_TO)" == *@* ]] ||
      fail "The privacy page tells people to answer the email with their code. Set CHESS_COACH_MAIL_REPLY_TO to an address that you read before you open the site."
  fi
  echo "Sending the settings for $target."
  for name in SUPABASE_URL SUPABASE_SECRET_KEY SUPABASE_DB_HOST SUPABASE_DB_PASSWORD OPENROUTER_API_KEY RESEND_API_KEY ALLOWED_EMAIL CHESS_COACH_SIGN_UP \
    CHESS_COACH_MAIL_FROM CHESS_COACH_MAIL_REPLY_TO CHESS_COACH_USERNAME CHESS_COACH_PLAYER_NAME CHESS_COACH_MORE_PLAYERS CHESS_COACH_JEV CHESS_COACH_MEANING \
    CHESS_COACH_DAILY_USD CHESS_COACH_BUCKET; do
    value="$(setting "$name")"
    [ "$name" != CHESS_COACH_USERNAME ] || value="${value:-$(player username)}"
    [ "$name" != CHESS_COACH_PLAYER_NAME ] || value="${value:-$(player name)}"
    [ "$name" != CHESS_COACH_MORE_PLAYERS ] || value="$(more_players)" || fail "The list of more players cannot be read."
    case "$name" in # what is off is said too, or Vercel keeps what was sent before
      CHESS_COACH_JEV | CHESS_COACH_MEANING) value="${value:-0}" ;;
      CHESS_COACH_SIGN_UP)
        value="${value:-owner}"
        [[ "$value" =~ ^(owner|open)$ ]] || fail "CHESS_COACH_SIGN_UP has to be owner or open."
        ;;
      CHESS_COACH_MAIL_FROM) value="${value:-ChessBrain <onboarding@resend.dev>}" ;;
      CHESS_COACH_MAIL_REPLY_TO) value="${value:-none}" ;;
      # The site has its own value for these two, and one that nobody has set is not sent.
      CHESS_COACH_DAILY_USD)
        [ -n "$value" ] || continue
        [[ "$value" =~ ^[0-9]*\.?[0-9]+$ ]] || fail "CHESS_COACH_DAILY_USD has to be a number of dollars, such as 0.50."
        ;;
      CHESS_COACH_BUCKET) [ -n "$value" ] || continue ;;
    esac
    [ -n "$value" ] || fail "$name is not set. Put it in $root/.env."
    # Over standard input, because other people on this computer can read a command line.
    printf '%s' "$value" | vercel env add "$name" --environment "$target" --sensitive --force --yes --scope "$scope" \
      >/dev/null 2>"$staging/.env-error" || fail "Vercel did not take $name."
    rm -f "$staging/.env-error"
    # A key set for the whole computer goes before the one in .env, and nobody would think of it.
    echo "  $name${!name:+, as it is set on this computer and not from .env}"
  done
fi

[ "$only_settings" = no ] || exit 0

echo "Deploying a $target."
vercel deploy --yes --scope "$scope" --environment "$target" ${region:+--regions "$region"}
