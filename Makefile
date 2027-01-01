# Without a static output style, Nx hides task output outside a terminal
NX := npx nx --output-style=static

.DEFAULT_GOAL := help
.PHONY: help dev-setup dev build test lint format clean release

help: ## List the targets
	@grep -hE '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{ printf "%-10s %s\n", $$1, $$2 }'

dev-setup: ## Install the dependencies and linters
	npm ci
	python3 -m venv .venv
	.venv/bin/pip install --quiet --requirement requirements-dev.txt

dev: ## Install the working copy into the Steam games on this machine, with DevTools (Linux)
	./install.sh --devtools

build: ## Pack the last commit into dist/fbwg-mod.zip
	$(NX) run fbwg-mod:build

test: ## Run every test
	$(NX) run fbwg-mod:test

lint: ## Run the linters and check formatting
	$(NX) run fbwg-mod:lint

format: ## Format the JavaScript and shell scripts
	$(NX) run fbwg-mod:format

clean: ## Remove build output and caches
	rm -rf dist .nx

release: build ## Attach the zip to the GitHub release of the current version (run by CI)
	gh release upload "v$$(node -p "require('./package.json').version")" dist/fbwg-mod.zip --clobber
