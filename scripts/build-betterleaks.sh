#!/usr/bin/env bash
set -euo pipefail

output=$(mkdir -p "$1" && cd "$1" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

commit=e83ab37bc773dc4e4767e48d77430583aabae6b3
checksum=b140dfb4de51b3de069509feacc4f9c563205abc5c89fc9f65f14ad4b845b160
curl -fsSL "https://codeload.github.com/betterleaks/betterleaks/tar.gz/$commit" -o "$work/source.tar.gz"
cd "$work"
printf '%s  source.tar.gz\n' "$checksum" | shasum -a 256 -c

tar -xzf source.tar.gz --strip-components=1
node bindings/node/scripts/build-addon.mjs

for addon in dist/node-addons/*.node; do
  case "$(uname -s)" in
    Darwin) strip -S "$addon" ;;
    Linux) strip --strip-unneeded "$addon" ;;
  esac
  cp "$addon" "$output/"
done
cp LICENSE "$output/LICENSE"
