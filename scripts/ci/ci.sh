#!/bin/sh
set -eu
# Runs the checks on this machine, on a clean copy of one commit, so uncommitted changes are never part of what passes.
# Each job is a make target. The copy lives in .git/local-ci and keeps its packages and Astro's image cache, so only
# the first run is slow. `make ci`, `make ship` and the pre-push hook run it.
#
# Usage: ci.sh <commit> <make target>...
#   FORCE=1    run a job again although it passed on the same files in the last day

# Git sets these for hooks and make for its children; both would leak into the copy's own git and npm calls.
# shellcheck disable=SC2046 # one name per word
unset $(git rev-parse --local-env-vars) MAKEFLAGS MFLAGS MAKELEVEL
commit="$(git rev-parse --verify --quiet "$1^{commit}")" || {
  echo "ci: no commit '$1' here" >&2
  exit 2
}
shift
# No targets would pass without checking anything, and `make ship` would then merge.
[ $# -gt 0 ] || {
  echo "ci: name the make targets to run" >&2
  exit 2
}
[ -z "$(git status --porcelain)" ] || echo "ci: uncommitted changes are not checked, only $(git rev-parse --short "$commit")"

repo="$(git rev-parse --show-toplevel)"
state="$(cd "$(git rev-parse --git-common-dir)" && pwd)/local-ci"
tree="$(git rev-parse "$commit^{tree}")"
mkdir -p "$state/passed"
find "$state/passed" -type f -mtime +0 -exec rm -f {} +

# Anything still to run?
todo=''
for job in "$@"; do
  if [ -z "${FORCE:-}" ] && [ -e "$state/passed/$tree-$(echo "$job" | tr : -)" ]; then
    echo "ci: $job already passed on these files"
  else
    todo="$todo $job"
  fi
done
[ -n "$todo" ] || exit 0

# One run at a time: they share the copy. A lock whose process is gone is taken over.
unlock() {
  rm -f "$state/lock/pid"
  rmdir "$state/lock"
}
until mkdir "$state/lock" 2> /dev/null; do
  holder="$(cat "$state/lock/pid" 2> /dev/null || true)"
  if [ -n "$holder" ] && ! kill -0 "$holder" 2> /dev/null; then
    unlock
    continue
  fi
  [ -n "${waiting:-}" ] || echo "ci: waiting for another run (process ${holder:-starting})"
  waiting=1
  sleep 2
done
echo $$ > "$state/lock/pid"
trap unlock EXIT
trap 'exit 130' INT TERM

copy="$state/copy"
[ -d "$copy/.git" ] || git init -q "$copy"
git -C "$copy" fetch -q --no-tags "$repo" "+$commit:refs/heads/ci"
git -C "$copy" checkout -q -f --detach "$commit"
git -C "$copy" clean -qffdx -e /node_modules
cd "$copy"

start="$(date +%s)"
packages="$(git rev-parse HEAD:package-lock.json)"
if [ "$(cat "$state/packages" 2> /dev/null || true)" != "$packages" ]; then
  echo "ci: installing the packages"
  # npm ci starts from nothing, so keep the image cache aside: encoding every image again takes minutes.
  [ ! -d node_modules/.astro ] || mv node_modules/.astro "$state/astro"
  npm ci --no-audit --no-fund
  [ ! -d "$state/astro" ] || mv "$state/astro" node_modules/.astro
  echo "$packages" > "$state/packages"
fi
export E2E_PORT="${E2E_PORT:-4519}"
for job in $todo; do
  echo "ci: $job"
  make --no-print-directory "$job" < /dev/null || {
    echo "ci: $job FAILED at $(git rev-parse --short HEAD)" >&2
    exit 1
  }
  touch "$state/passed/$tree-$(echo "$job" | tr : -)"
done
echo "ci: passed at $(git rev-parse --short HEAD) in $(($(date +%s) - start))s:$todo"
