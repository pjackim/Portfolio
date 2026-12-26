#!/bin/sh
set -eu
# Builds the site here, then starts the Pages deploy of master. The deploy builds master on GitHub, so this refuses when
# HEAD holds other files than master: merge those with `make ship` instead, which deploys them. `make deploy` runs it.
#
# Usage: deploy.sh     DRY=1 stops before it starts the deploy

repo="${REPO:-pjackim/Portfolio}"
refuse() {
  echo "Not deploying: $1" >&2
  exit 1
}

[ -z "$(git status --porcelain --untracked-files=no)" ] || refuse 'commit your changes first'
git fetch -q origin +refs/heads/master:refs/remotes/origin/master
git diff --quiet HEAD origin/master || refuse 'HEAD differs from master; merge it with make ship PR=<number>, which deploys it'
"${MAKE:-make}" --no-print-directory build
if [ -n "${DRY:-}" ]; then
  echo "Dry run: built; the deploy of $(git rev-parse --short origin/master) was not started."
  exit 0
fi
gh workflow run deploy.yml --repo "$repo" --ref master
