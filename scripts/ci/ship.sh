#!/bin/sh
set -eu
# Merges a pull request once every check passes on this machine, on the pull request merged with master. A merge deploys
# the site (.github/workflows/deploy.yml). Nothing on GitHub stops a merge from the website, so this is the gate.
# `make ship PR=12` runs it.
#
# Usage: ship.sh <number> <make target>...
#                             DRY=1 checks everything and merges nothing
#                             FORK=1 allows a pull request from a fork: its code runs here, so read it first

pr="${1:-}"
[ $# -eq 0 ] || shift
case "$pr" in '' | *[!0-9]*)
  echo "ship: give the pull request's number, such as make ship PR=12" >&2
  exit 2
  ;;
esac
command -v gh > /dev/null 2>&1 || {
  echo "ship: install gh first (brew install gh), then gh auth login" >&2
  exit 1
}
refuse() {
  echo "Not merging #$pr: $1" >&2
  exit 1
}
# `gh` picks the repository this one was forked from, so it is named here (CLAUDE.md, "GitHub").
repo="${REPO:-pjackim/Portfolio}"
field() { gh api "repos/$repo/pulls/$pr" --jq "$1"; }

main="$(field .base.repo.default_branch)"
[ "$(field .state)" = open ] || refuse "it is not open"
[ "$(field .draft)" = false ] || refuse "it is a draft"
[ "$(field .base.ref)" = "$main" ] || refuse "it is not for $main"
[ "$(field '.head.repo.full_name == .base.repo.full_name')" = true ] || [ -n "${FORK:-}" ] ||
  refuse "it comes from a fork, and the checks would run its code here; read it, then add FORK=1"
head="$(field .head.sha)"

# Merged here, since GitHub's own copy (refs/pull/<n>/merge) stays on the old $main until the pull request changes. The
# tree is what the merge commit will hold.
git fetch -q origin "+refs/heads/$main:refs/remotes/origin/$main" "+refs/pull/$pr/head:refs/ci/pr-head" ||
  refuse "could not fetch it"
[ "$(git rev-parse refs/ci/pr-head)" = "$head" ] || refuse "it changed meanwhile; run this again"
base="$(git rev-parse "refs/remotes/origin/$main")"
tree="$(git merge-tree --write-tree "$base" "$head")" || refuse "it conflicts with $main; merge $main into it first"
git update-ref refs/ci/pr "$(git commit-tree "$tree" -p "$base" -p "$head" -m "Merge pull request #$pr")"

echo "#$pr: $(field .title)"
sh "$(git rev-parse --show-toplevel)/scripts/ci/ci.sh" "$(git rev-parse refs/ci/pr)" "$@" || refuse "the checks failed (above)"
git fetch -q origin "+refs/heads/$main:refs/remotes/origin/$main"
[ "$(git rev-parse "refs/remotes/origin/$main")" = "$base" ] || refuse "$main moved meanwhile; run this again"
[ -z "${DRY:-}" ] || {
  echo "Dry run: every check passed; #$pr is not merged."
  exit 0
}

# The status shows on the pull request that the checks passed, and where. The merge takes only the commit checked.
gh api --silent "repos/$repo/statuses/$head" -f state=success -f context="make ship" \
  -f description="Every check passed on a $(uname -s) $(uname -m) machine, merged with $main" ||
  echo "ship: could not record the result on the pull request; going on" >&2
gh api --silent -X PUT "repos/$repo/pulls/$pr/merge" -f merge_method=merge -f sha="$head" || refuse "GitHub refused the merge"
echo "Merged #$pr."
