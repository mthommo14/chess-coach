#!/usr/bin/env bash
# Puts the hosted copy of Chess Coach on Vercel, as a preview unless told otherwise. README.md has the setup.
#   --production   replace the live site, after a preview has been looked at; only from a commit that is on origin,
#                  with nothing left uncommitted, because the site's notice links to it
#   --dry-run      put the site together and build it here the way Vercel does, and send nothing
#   --settings     send the settings to Vercel first, as secrets that cannot be read back
#   --settings-only  send the settings and stop
#   --from-computer NAME  take this one setting from the environment of this computer, when .env does not have it
#   --stage FOLDER   lay the site out in this new folder, without the web app, and stop: nothing is built or sent
# Every setting comes from .env. One that only the environment of this computer has is refused, because it can belong to
# something else. Besides what is sent, it reads CHESS_COACH_VERCEL_SCOPE (the Vercel team), and, if they are not the
# usual ones, CHESS_COACH_VERCEL_PROJECT (chessbrain) and CHESS_COACH_VERCEL_REGION (near the Supabase project).
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
staging="$root/.scratch_deploy"
target=preview
send=no
dry=no
only_settings=no
only_stage=no
from_computer=" "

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
    --from-computer)
      [ $# -gt 1 ] || fail "--from-computer needs the name of a setting."
      from_computer+="$2 "
      shift
      ;;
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

# What .env says for a setting, without running anything in that file. Nothing when it has none.
in_file() {
  local line value=""
  [ -f "$root/.env" ] || return 0
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    [[ "$line" != "$1="* ]] || value="${line#*=}"
  done <"$root/.env"
  [[ ! "$value" =~ ^\"(.*)\"$ && ! "$value" =~ ^\'(.*)\'$ ]] || value="${BASH_REMATCH[1]}"
  printf '%s' "$value"
}

# Whether only this computer's environment has it.
only_here() { [ -z "$(in_file "$1")" ] && [ -n "${!1:-}" ]; }
asked_for() { [[ "$from_computer" == *" $1 "* ]]; }

setting() {
  if only_here "$1" && asked_for "$1"; then printf '%s' "${!1}"; else in_file "$1"; fi
}

# Everything that is wrong is said at once, before anything is put together or sent.
wrong=""
problem() { wrong+="  $1"$'\n'; }

# Whether a setting may be used as it is. One of this computer that nobody asked for is a problem.
may_use() {
  if only_here "$1" && ! asked_for "$1"; then
    problem "$1 is set on this computer and not in .env. Write it in .env, or add --from-computer $1 to use this one."
    return 1
  fi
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

what_is_sent="SUPABASE_URL SUPABASE_SECRET_KEY SUPABASE_DB_HOST SUPABASE_DB_PASSWORD OPENROUTER_API_KEY RESEND_API_KEY ALLOWED_EMAIL
  CHESS_COACH_SIGN_UP CHESS_COACH_MAIL_FROM CHESS_COACH_MAIL_REPLY_TO CHESS_COACH_USERNAME CHESS_COACH_PLAYER_NAME
  CHESS_COACH_MORE_PLAYERS CHESS_COACH_JEV CHESS_COACH_MEANING CHESS_COACH_DAILY_USD CHESS_COACH_BUCKET"
names=() values=() # what is sent, once `collect_settings` has found nothing wrong

# Vercel keeps a setting that is not sent again. So what can change who gets in or whom the email is from has to be
# written down, and what may be left out is named with what comes of it.
collect_settings() {
  local name value open=no
  [ "$(setting CHESS_COACH_SIGN_UP)" != open ] || open=yes
  for name in $what_is_sent; do
    may_use "$name" || continue
    value="$(setting "$name")"
    case "$name" in
      CHESS_COACH_SIGN_UP)
        [[ "$value" =~ ^(owner|open)$ ]] ||
          problem "$name has to be owner or open: open lets anyone make an account, and owner lets in nobody but you."
        ;;
      CHESS_COACH_MAIL_FROM)
        if [ -z "$value" ]; then
          problem "$name is not set. Without a domain of your own, add this line, which reaches only you: $name=\"ChessBrain <onboarding@resend.dev>\""
        elif [ $open = yes ] && [[ "$value" == *resend.dev* ]]; then
          problem "Resend's shared sender reaches only you. Set $name to an address on your own domain before you open the site."
        fi
        ;;
      CHESS_COACH_MAIL_REPLY_TO)
        if [ $open = yes ] && [[ "$value" != *@* ]]; then
          problem "The privacy page tells people to answer the email with their code. Set $name to an address that you read before you open the site."
        elif [ -z "$value" ]; then
          problem "$name is not set. Write an address that you read, or none while the site is for you alone."
        fi
        ;;
      CHESS_COACH_USERNAME | CHESS_COACH_PLAYER_NAME)
        [ -n "$value" ] || value="$(player "$([ "$name" = CHESS_COACH_USERNAME ] && echo username || echo name)")"
        [ -n "$value" ] || problem "$name is not set, and .local/player.json does not have it."
        ;;
      CHESS_COACH_MORE_PLAYERS)
        value="$(more_players)" || problem "The list of more players cannot be read."
        [ "$value" != "[]" ] || echo "No more players are named, so the site is told that there are none."
        ;;
      CHESS_COACH_JEV | CHESS_COACH_MEANING)
        [ -n "$value" ] || echo "$name is not set, so it is turned off on the site."
        value="${value:-0}"
        ;;
      CHESS_COACH_DAILY_USD | CHESS_COACH_BUCKET)
        if [ -z "$value" ]; then
          echo "$name is not set, so the site keeps what it has."
          continue
        fi
        [ "$name" = CHESS_COACH_BUCKET ] || [[ "$value" =~ ^[0-9]*\.?[0-9]+$ ]] ||
          problem "$name has to be a number of dollars, such as 0.50."
        ;;
      *) [ -n "$value" ] || problem "$name is not set." ;;
    esac
    names+=("$name") values+=("$value")
  done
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
  ! may_use CHESS_COACH_VERCEL_SCOPE || [ -n "$scope" ] || problem "CHESS_COACH_VERCEL_SCOPE is not set. It is your Vercel team."
  may_use CHESS_COACH_VERCEL_PROJECT || true
  project="$(setting CHESS_COACH_VERCEL_PROJECT)"
  project="${project:-chessbrain}"
  region="$(setting CHESS_COACH_VERCEL_REGION)"
  if may_use CHESS_COACH_VERCEL_REGION && [ -z "$region" ] && [ "$only_settings $dry" = "no no" ]; then
    echo "CHESS_COACH_VERCEL_REGION is not set, so Vercel chooses where the site runs, which can be far from its database."
  fi
  [ "$send" = no ] || collect_settings
  [ -z "$wrong" ] || fail "Nothing was sent. Put this right in $root/.env first:"$'\n'"${wrong%$'\n'}"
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
  echo "Sending the settings for $target."
  for i in "${!names[@]}"; do
    name="${names[$i]}"
    # Over standard input, because other people on this computer can read a command line.
    printf '%s' "${values[$i]}" | vercel env add "$name" --environment "$target" --sensitive --force --yes --scope "$scope" \
      >/dev/null 2>"$staging/.env-error" || fail "Vercel did not take $name."
    rm -f "$staging/.env-error"
    if only_here "$name"; then echo "  $name, as it is set on this computer and not from .env"; else echo "  $name"; fi
  done
fi

[ "$only_settings" = no ] || exit 0

echo "Deploying a $target."
vercel deploy --yes --scope "$scope" --environment "$target" ${region:+--regions "$region"}
