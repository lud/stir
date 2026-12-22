_npm_deps:
  out=$(npm install 2>&1) && echo "all dependencies fetched" || { echo "$out"; exit 1; }

typecheck:
  node_modules/.bin/tsc --noEmit

test:
  excuse check --run-coverage

validate:
  claude plugin validate .

_git_status:
  git status

# `claude plugin` writes to the config directory its own environment points at, so
# a machine that sets CLAUDE_CONFIG_DIR needs one pass per directory holding a copy.

# Reinstall the plugin from this checkout.
install: check
  #!/usr/bin/env bash
  set -euo pipefail

  reinstall() { # reinstall [env-args...]
    if env "$@" claude plugin marketplace list --json | jq -e 'any(.[]; .name == "stir")' >/dev/null; then
      env "$@" claude plugin marketplace update stir
    else
      env "$@" claude plugin marketplace add "{{justfile_directory()}}"
    fi
    env "$@" claude plugin uninstall stir@stir || true
    env "$@" claude plugin install stir@stir
  }

  if [ -n "${CLAUDE_CONFIG_DIR:-}" ]; then
    echo "==> $CLAUDE_CONFIG_DIR"
    reinstall
    if [ -d "$HOME/.claude" ]; then
      echo "==> $HOME/.claude"
      reinstall -u CLAUDE_CONFIG_DIR
    fi
  else
    echo "==> $HOME/.claude"
    reinstall
  fi

check: _npm_deps typecheck test validate _git_status

release bump: check
  release-this {{bump}}

push-release:
  release-this --push
