# Thin wrappers over the npm scripts in package.json, which stay the source of truth.
# npm is the package manager (package-lock.json); Node >=22.18, 24 in CI (.nvmrc).

NPM ?= npm
REPO ?= pjackim/Portfolio
COMMIT ?= HEAD

.DEFAULT_GOAL := help
.PHONY: help all setup build check lint format test test-unit test-e2e lhci ci ship dev preview clean deploy

help: ## List the targets
	@awk 'BEGIN { FS = ":.*## " } /^[a-z0-9-]+:.*## / { printf "  %-10s %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

all: lint test-unit build test-e2e ## Lint, unit tests, build and end-to-end tests (the CI gate)

setup: ## Install dependencies from the lockfile, the Playwright browsers and the git hooks
	$(NPM) ci
	npx playwright install chromium webkit
	@sh scripts/ci/setup-hooks.sh

build: ## Build the site into dist/ (no type check; see `make check`)
	$(NPM) run build:only
	$(NPM) run check:dist

check: ## Type-check with astro check
	$(NPM) run check

lint: ## Prettier, astro check and the media lint
	$(NPM) run lint

format: ## Fix Prettier formatting
	$(NPM) run format

test: test-unit test-e2e ## Unit tests, then end-to-end tests (needs a build)

test-unit: ## Node unit tests in tests/unit
	$(NPM) run test:unit

test-e2e: ## Playwright specs against `astro preview` of dist/
	$(NPM) run test:e2e

lhci: ## Lighthouse CI budgets against dist/
	$(NPM) run test:lhci

ci: ## Every check, on a clean copy of the last commit (QUICK=1 leaves out the browser tests and Lighthouse)
	@FORCE="$(FORCE)" sh scripts/ci/ci.sh "$(COMMIT)" ci:quick $(if $(QUICK),,ci:browser)

ship: ## Run every check on a pull request merged with master, then merge it, which deploys (PR=12; DRY=1 stops before)
	@DRY="$(DRY)" FORK="$(FORK)" REPO="$(REPO)" sh scripts/ci/ship.sh "$(PR)"

dev: ## Dev server at http://localhost:4321/Portfolio/
	$(NPM) run dev

preview: ## Serve dist/ locally
	$(NPM) run preview

clean: ## Delete build, cache and test output
	$(NPM) run clean

deploy: ## Re-run the Pages deploy of master (merging to master deploys on its own)
	gh workflow run deploy.yml --repo $(REPO) --ref master
