#!/bin/sh
# Linux and macOS: starts the game on http://localhost:8000/ and opens the browser. Needs python3 (macOS: xcode-select --install).
cd "$(dirname "$0")" && exec python3 serve.py "$@"
