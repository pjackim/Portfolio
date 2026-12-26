#!/bin/sh
set -eu
# Raises the version, commits it, tags the commit, pushes both and cuts a GitHub release. It does not deploy: only a
# merge to master does. Main moves by pull request alone, so from main or master the commit goes on a release branch.
# `make release` runs it.
#
# Usage: release.sh <patch|minor|major>     DRY=1 only shows what it would do

part="${1:-patch}"
repo="${REPO:-pjackim/Portfolio}"
refuse() {
  echo "Not releasing: $1" >&2
  exit 1
}

case "$part" in patch | minor | major) ;; *) refuse 'PART is patch, minor or major' ;; esac
[ -z "$(git status --porcelain --untracked-files=no)" ] || refuse 'commit your changes first'
command -v gh > /dev/null 2>&1 || refuse 'install gh first (make setup)'

next="$(node -p '
  const [major, minor, patch] = require("./package.json").version.split(".").map(Number);
  ({ major: [major + 1, 0, 0], minor: [major, minor + 1, 0], patch: [major, minor, patch + 1] })[process.argv[1]].join(".")
' "$part")"
tag="v$next"
git fetch -q --tags origin
if git rev-parse -q --verify "refs/tags/$tag" > /dev/null; then refuse "$tag exists already"; fi

branch="$(git branch --show-current)"
case "$branch" in main | master | '') branch="release/$tag" ;; esac
if [ -n "${DRY:-}" ]; then
  echo "Dry run: would commit $tag on $branch, tag it, push both to origin and cut the release on $repo."
  exit 0
fi

[ "$branch" = "$(git branch --show-current)" ] || git switch -q -c "$branch"
npm version "$next" --no-git-tag-version > /dev/null
git commit -q -m "chore(release): $tag" -- package.json package-lock.json
# The branch goes first: its push runs the checks, and nothing is tagged if they fail.
git push -q origin "HEAD:refs/heads/$branch" || refuse "the push failed; $tag is committed on $branch but not tagged"
git tag -a "$tag" -m "$tag"
git push -q origin "refs/tags/$tag"
gh release create "$tag" --repo "$repo" --verify-tag --generate-notes
echo "Released $tag from $branch. Open a pull request to bring the new version into main."
