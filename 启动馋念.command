#!/bin/zsh -f
set -eu
cd "${0:A:h}"
if [[ ! -x .venv/bin/python ]]; then
  print '请先按 README 安装馋念。'
  exit 1
fi
exec .venv/bin/python start.py
