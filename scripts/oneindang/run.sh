#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
root=$PWD
cli=$(command -v "${SUPABASE_CLI:-supabase}")
node_bin=$(command -v node)
if [ "$(uname -s)" != Darwin ] || [ "$(uname -m)" != arm64 ] || [ ! -x /usr/bin/sandbox-exec ]; then
  printf 'The isolated OneIndang launcher requires macOS on Apple silicon with sandbox-exec.\n' >&2
  exit 1
fi
scratch=$(mktemp -d /private/tmp/oneindang-exercise.XXXXXXXX)
# The native PostgreSQL key helper requires a path without spaces.
project="$scratch/project"
stack_home="$scratch/supabase-home"
app="$scratch/app"
mkdir -p "$project/supabase" "$scratch/home" "$scratch/tmp" "$app"
account=$(id -un)
clean=(env -i "PATH=$PATH" "HOME=$scratch/home" "TMPDIR=$scratch/tmp" "USER=$account" "LOGNAME=$account" LC_ALL=C "SUPABASE_HOME=$stack_home" SUPABASE_EXPERIMENTAL_STACK=1 SUPABASE_TELEMETRY_DISABLED=1 CI=1)
restricted=("${clean[@]}" /usr/bin/sandbox-exec -f "$root/scripts/oneindang/loopback.sb")
cleanup() {
  if [ ! -d "$stack_home/stacks" ] || [ -z "$(ls -A "$stack_home/stacks")" ]; then
    rm -rf "$scratch"
  elif "${restricted[@]}" "$cli" --workdir "$project" stack destroy --stack oneindang-exercise --yes >"$scratch/cleanup.log" 2>&1; then
    rm -rf "$scratch"
  else
    printf 'Could not clean up the isolated OneIndang stack. Inspect %s/cleanup.log.\n' "$scratch" >&2
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
"${restricted[@]}" "$node_bin" scripts/oneindang/check-loopback.mjs
sed 's/5432/5632/g' supabase/config.toml > "$project/supabase/config.toml"
cp -R supabase/migrations "$project/supabase/"
python3 scripts/oneindang/prepare-migrations.py "$project/supabase/migrations"
python3 scripts/oneindang/copy-app.py "$app"
# This is the only network-enabled phase. It downloads public native binaries before services or fixtures exist.
if ! "${clean[@]}" "$cli" --workdir "$project" stack install --runtime native >"$scratch/install.log" 2>&1; then
  grep -Ei 'ERROR:|failed:|unavailable|unsupported' "$scratch/install.log" >&2 || true
  exit 1
fi
if ! "${restricted[@]}" "$cli" --workdir "$project" stack start --runtime native --stack oneindang-exercise --frozen --eager -x functions,realtime,studio,analytics,pooler,mail >"$scratch/startup.log" 2>&1; then
  grep -Ei 'ERROR:|failed:|unavailable|unsupported' "$scratch/startup.log" >&2 || true
  exit 1
fi
"${restricted[@]}" "$node_bin" scripts/oneindang/setup-users.mjs "$scratch/startup.log" scripts/oneindang/exercise.sql "$scratch/accounts.env" 56321 56322
source "$scratch/accounts.env"
app_env=(env "VITE_SUPABASE_URL=$VITE_SUPABASE_URL" "VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY" VITE_ONEINDANG_EXERCISE=1)
cd "$app"
if [ "${1:-}" = --test ]; then
  "${restricted[@]}" "${app_env[@]}" TEST_PORT=56318 \
    "PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-$HOME/Library/Caches/ms-playwright}" \
    "ONEINDANG_BROWSER_OUTPUT=${ONEINDANG_BROWSER_OUTPUT:-$scratch/browser-output}" \
    "ONEINDANG_EVIDENCE=${ONEINDANG_EVIDENCE:-}" "ONEINDANG_PASSWORDS_FILE=$scratch/exercise-passwords.json" \
    "$node_bin" node_modules/@playwright/test/cli.js test "${@:2}"
else
  printf 'OneIndang exercise: http://127.0.0.1:56318/oneindang\nExercise passwords: open %s/exercise-passwords.json locally.\nCtrl-C stops the app and deletes the exercise stack.\n' "$scratch"
  "${restricted[@]}" "${app_env[@]}" "$node_bin" node_modules/vite/bin/vite.js --host 127.0.0.1 --port 56318 --strictPort
fi
