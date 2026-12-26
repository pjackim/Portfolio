# The commands for this repository. They call the npm scripts in package.json, which stay the source of truth.
# npm is the package manager (package-lock.json); Node >=22.18, 24 in CI (.nvmrc).
# Pass options as variables, such as `make test ARGS="tests/smoke.spec.ts"`.

NPM ?= npm
REPO ?= pjackim/Portfolio
COMMIT ?= HEAD
PART ?= patch
PORT ?= 4321

# What `make ci`, `make ship`, the pre-push hook and .github/workflows/ci.yml run, in this order.
QUICK_JOBS := lint test-unit build
CI_JOBS := $(QUICK_JOBS) test-e2e lhci

# NO_COLOR=1 turns the colors off.
ifndef NO_COLOR
BOLD := \033[1m
DIM := \033[2m
CYAN := \033[36m
GREEN := \033[32m
OFF := \033[0m
endif

define BANNER
 ___         _    __     _ _
| _ \___ _ _| |_ / _|___| (_)___
|  _/ _ \ '_|  _|  _/ _ \ | / _ \.
|_| \___/_|  \__|_| \___/_|_\___/
endef
export BANNER

.DEFAULT_GOAL := help
.NOTPARALLEL:
.PHONY: help tldr setup all build up host down clean test test-unit test-e2e lhci fmt lint check ci ship bump release \
	deploy commit

help: ## List the targets
	@printf '$(CYAN)%s$(OFF)\n' "$$(printf '%s' "$$BANNER" | sed 's/\.$$//')"
	@printf "$(DIM)Parker Jackim's portfolio site, built with Astro$(OFF)\n\n"
	@awk 'BEGIN { FS = ":.*## " } /^[a-z0-9-]+:.*## / { printf "  $(CYAN)%-10s$(OFF) %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

tldr: ## The few commands you need
	@printf '$(BOLD)make setup$(OFF)              install everything\n'
	@printf '$(BOLD)make up HOTRELOAD=1$(OFF)     work on the site at http://localhost:$(PORT)/Portfolio/ (make down stops it)\n'
	@printf '$(BOLD)make ci$(OFF)                 run every check before you push\n'

setup: ## Check the tools, offer to install missing ones, then install packages, browsers and git hooks (DRY=1 only lists)
	@DRY="$(DRY)" sh scripts/setup.sh

all: setup fmt lint build test ## The full process: setup, fmt, lint, build, test

build: ## Build the site into dist/ and check its size
	$(NPM) run build:only
	$(NPM) run check:dist

up: down ## Build, then serve on 0.0.0.0 in the background (HOTRELOAD=1 reloads on save, PORT=4321)
ifdef HOTRELOAD
	npx astro dev --background --host 0.0.0.0 --port $(PORT)
else
	@$(MAKE) --no-print-directory build
	npx astro preview --background --host 0.0.0.0 --port $(PORT)
endif
	@printf '$(GREEN)Serving$(OFF) http://localhost:$(PORT)/Portfolio/  $(DIM)make down stops it$(OFF)\n'

host: up ## Same as make up

down: ## Stop what make up started
	@if [ -x node_modules/.bin/astro ]; then npx astro dev stop; npx astro preview stop; fi

clean: ## Delete all that setup and build bring back, and free its disk space (DRY=1 lists, SCRATCH=1 adds .cache/)
	@node scripts/clean.ts --all $(if $(DRY),--dry-run) $(if $(SCRATCH),--scratch)

test: test-unit test-e2e ## Unit tests, then browser tests (ARGS="..." goes to Playwright)

test-unit: ## Unit tests in tests/unit
	$(NPM) run test:unit

test-e2e: dist/index.html ## Browser tests against dist/, building it first if it is missing (ARGS="...")
	$(NPM) run test:e2e -- $(ARGS)

lhci: dist/index.html ## Lighthouse budgets against dist/, building it first if it is missing
	$(NPM) run test:lhci

dist/index.html:
	@$(MAKE) --no-print-directory build

fmt: ## Format code, Markdown, config and shell scripts in place
	$(NPM) run format
	@if command -v shfmt > /dev/null; then shfmt -w scripts .githooks/pre-push; \
		else echo 'fmt: shfmt is missing, so the shell scripts were left alone (make setup offers it)'; fi

lint: ## Read-only checks: Prettier, types and media
	$(NPM) run lint

check: ## Types only
	$(NPM) run check

ci: ## Every check, on a clean copy of the last commit (QUICK=1 leaves out the browser tests and Lighthouse)
	@FORCE="$(FORCE)" sh scripts/ci/ci.sh "$(COMMIT)" $(if $(QUICK),$(QUICK_JOBS),$(CI_JOBS))

ship: ## Run every check on a pull request merged with master, then merge it, which deploys (PR=12; DRY=1 stops before)
	@DRY="$(DRY)" FORK="$(FORK)" REPO="$(REPO)" sh scripts/ci/ship.sh "$(PR)" $(CI_JOBS)

bump: ## Raise the version in package.json (PART=patch|minor|major)
	@case "$(PART)" in patch | minor | major) ;; *) echo 'bump: PART is patch, minor or major' >&2; exit 2 ;; esac
	@$(NPM) version "$(PART)" --no-git-tag-version

release: ## Bump, tag, push the tag and cut a GitHub release; deploys nothing (PART=..., DRY=1 only shows the plan)
	@DRY="$(DRY)" REPO="$(REPO)" sh scripts/release.sh "$(PART)"

deploy: ## Build, then deploy master to GitHub Pages again; refuses unless HEAD holds the same files
	@REPO="$(REPO)" DRY="$(DRY)" MAKE="$(MAKE)" sh scripts/deploy.sh

commit: ## Commit with a written message (omp)
	@omp commit --model ergo || omp commit
