#!/usr/bin/env bash
set +x
set -euo pipefail
command -v node >/dev/null || { echo 'FileFerry requires Node.js 22 or later.' >&2; exit 1; }
command -v envman >/dev/null || { echo 'FileFerry requires Bitrise envman.' >&2; exit 1; }
# envman detects a shell pipe but can silently ignore Node's socket-backed stdin.
url=$(node "$(dirname "$0")/lib/main.mjs")
[[ -n "$url" ]] || { echo 'FileFerry did not return a link.' >&2; exit 1; }
if ! printf '%s' "$url" | envman add --key FILEFERRY_DOWNLOAD_URL --sensitive --no-expand; then
  echo 'Upload completed but export failed. Find the link in FileFerry Shared files.' >&2
  exit 1
fi
echo 'FileFerry verified the upload and exported FILEFERRY_DOWNLOAD_URL.'
