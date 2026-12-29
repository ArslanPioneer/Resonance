#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../mobile"
node -e 'const [major, minor] = process.versions.node.split(".").map(Number); if (major < 22 || major === 22 && minor < 13) throw Error("Use Node 22.13+ for this project")'
npm ci --no-audit --no-fund
npm test
npm run sync
