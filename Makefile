# Lemon: common developer tasks. `make help` lists them.
# The backend runs from .venv (Python 3.12+); the frontend lives in frontend/ (Node 22).

PYTHON ?= python3
VENV   ?= .venv
PY     := $(VENV)/bin/python
PORT   ?= 3301
E2E    ?= run-invest.mjs
URL    ?= http://127.0.0.1:$(PORT)

# Tests and the dev server run without the ~2 GB speech models and without the BoC sandbox.
TEST_ENV := FYLAX_STT=0 BOC_MODE=mock

.PHONY: help install install-backend install-frontend dev test lint build e2e clean

help:
	@echo "make install   create .venv, install Python + frontend dependencies"
	@echo "make dev       run the backend on 127.0.0.1:$(PORT) (mock bank, no speech models)"
	@echo "make test      run the Python unit tests"
	@echo "make lint      ruff (if configured) + TypeScript typecheck"
	@echo "make build     build the React app into frontend/dist"
	@echo "make e2e       run one e2e suite against a running server: make e2e E2E=run-prevent.mjs PORT=3301"
	@echo "make clean     remove build output and caches"

install: install-backend install-frontend

install-backend:
	test -x $(PY) || $(PYTHON) -m venv $(VENV)
	$(PY) -m pip install --upgrade pip
	$(PY) -m pip install -r requirements.txt
	if [ -f requirements-dev.txt ]; then $(PY) -m pip install -r requirements-dev.txt; fi

install-frontend:
	cd frontend && npm ci

dev:
	$(TEST_ENV) FYLAX_OPEN=1 $(PY) -m uvicorn app.main:app --host 127.0.0.1 --port $(PORT) --reload

test:
	$(TEST_ENV) $(PY) -m pytest -q tests

lint:
	if [ -f ruff.toml ] || [ -f .ruff.toml ] || { [ -f pyproject.toml ] && grep -q '^\[tool\.ruff' pyproject.toml; }; then \
		$(PY) -m ruff check app tests; \
	else echo "no ruff configuration, skipping Python lint"; fi
	cd frontend && npx tsc --noEmit -p . && npm run lint --if-present

build:
	cd frontend && npm run build

# Needs a server on $(URL) (see `make dev` or tests/e2e/README.md) and Playwright's Chromium.
e2e:
	cd tests/e2e && { test -d node_modules || npm ci; }
	cd tests/e2e && FYLAX_URL=$(URL) node $(E2E)

clean:
	rm -rf frontend/dist .pytest_cache .ruff_cache
	find app tests bench -name __pycache__ -type d -prune -exec rm -rf {} +
