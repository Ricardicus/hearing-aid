#!/bin/bash
set -eu
cd "$(dirname "$0")"
./setup.sh
exec python3 serve.py
