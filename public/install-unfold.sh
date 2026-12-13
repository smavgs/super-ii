#!/bin/sh
# Super ii • sii-unfold for Apple Silicon. Use a private temporary directory.
# Proprietary client notice https://superii.site/clients/sii-unfold-NOTICE.txt
set -eu
if [ "$(uname -s)" != Darwin ] || [ "$(uname -m)" != arm64 ]; then
  echo "sii-unfold v0.4.0 requires an Apple Silicon Mac." >&2
  exit 1
fi
dir=${SUPERII_INSTALL_DIR:-"$HOME/.local/bin"}
case "$dir" in /*) ;; *) echo "Use an absolute installation directory." >&2; exit 1 ;; esac
expected=4d9ece0453cbf321ff52dad0c0121ae43b4c89b059d991d9c67073d322cd1232
umask 077
mkdir -p "$dir"
if [ -d "$dir/sii-unfold" ] || [ -L "$dir/sii-unfold" ]; then
  echo 'Refusing a symlink or directory as the install target.' >&2
  exit 1
fi
tmp=$(mktemp -d "$dir/.unfold.XXXXXXXX")
trap 'rm -f "$tmp/sii-unfold"; rmdir "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
curl -fsSL --proto '=https' --proto-redir '=https' --max-time 120 'https://superii.site/clients/sii-unfold/v0.4.0/sii-unfold-macos-arm64' -o "$tmp/sii-unfold"
actual=$(shasum -a 256 "$tmp/sii-unfold")
if [ "${actual%% *}" != "$expected" ]; then
  echo "The download failed SHA-256 verification. Your existing installation was kept." >&2
  exit 2
fi
chmod 755 "$tmp/sii-unfold"
mv -f "$tmp/sii-unfold" "$dir/sii-unfold"
echo "Verified and installed sii-unfold v0.4.0 at $dir/sii-unfold"
case ":$PATH:" in *":$dir:"*) ;; *) echo 'Add the install directory to your PATH to run sii-unfold by name.' ;; esac
