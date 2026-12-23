#!/bin/bash
set -eu
cd "$(dirname "$0")"
./setup.sh
python3 -m http.server 8787 --bind 127.0.0.1 --directory site
