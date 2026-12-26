#!/bin/sh
set -eu
# Checks the tools this repository needs, offers to install the missing ones, then installs the npm packages, the
# Playwright browsers and the git hooks. `make setup` runs it.
#
# Usage: setup.sh     DRY=1 lists what is there and what is missing, and changes nothing

cd "$(dirname "$0")/.."
missing=''
found() { printf '  \033[32mok\033[0m       %-10s %s\n' "$1" "$2"; }
lacks() { printf '  \033[31mmissing\033[0m  %-10s %s\n' "$1" "$2"; }
have() { command -v "$1" > /dev/null 2>&1; }

# need <command> <Homebrew formula> <required|optional> <what for>
need() {
  if have "$1"; then
    found "$1" "$4"
    return
  fi
  lacks "$1" "$4 ($3)"
  if [ -z "${DRY:-}" ] && [ -t 0 ] && have brew; then
    printf '  Install %s with Homebrew now? [y/N] ' "$2"
    read -r answer
    case "$answer" in [Yy]*) brew install "$2" && return ;; esac
  fi
  [ "$3" = optional ] || missing="$missing $1"
}

echo 'Tools'
need git git required 'version control'
need node node required 'runs everything here'
need npm node required 'installs the packages'
need ffmpeg ffmpeg optional 'npm run media'
need gh gh optional 'make ship, release and deploy'
need shfmt shfmt optional 'make fmt, for shell scripts'

if have node && ! node -e 'const [a, b] = process.versions.node.split("."); process.exit(a > 22 || (a == 22 && b >= 18) ? 0 : 1)'; then
  lacks node "22.18 or newer; this is $(node --version)"
  missing="$missing node>=22.18"
fi

if [ -n "${DRY:-}" ]; then
  echo 'Installed by make setup'
  if [ -d node_modules ]; then found packages node_modules; else lacks packages node_modules; fi
  if [ "$(git config --get core.hooksPath || true)" = .githooks ]; then found hooks .githooks; else lacks hooks .githooks; fi
  exit 0
fi
if [ -n "$missing" ]; then
  echo "setup: install these first:$missing" >&2
  exit 1
fi

npm ci
npx playwright install chromium webkit
sh scripts/ci/setup-hooks.sh
