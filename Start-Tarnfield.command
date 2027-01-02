#!/bin/zsh
set -e
cd "${0:A:h}"
if [[ -d tarnfield && ! -f package.json ]]; then
  cd tarnfield
fi
if [[ ! -f tools/local.mjs ]]; then
  print -u2 'Keep this launcher beside the Tarnfield project or inside its source folder.'
  exit 1
fi
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v npm >/dev/null; then
  print -u2 'Install Node.js 22.13 or newer with npm before running this local project.'
  exit 1
fi
if [[ ! -f node_modules/wrangler/bin/wrangler.js ]]; then
  npm ci --no-audit --no-fund
fi
exec npm run local
