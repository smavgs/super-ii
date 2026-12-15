#!/bin/sh
# Super ii • sii-unfold and the member download helper for Apple Silicon.
# https://superii.site/clients/sii-unfold-NOTICE.txt
set -eu
umask 077
if [ "$(uname -s)" != Darwin ] || [ "$(uname -m)" != arm64 ]; then
  echo 'Sii Unfold requires an Apple Silicon Mac.' >&2
  exit 1
fi
dir=${SUPERII_INSTALL_DIR:-"$HOME/.local/bin"}
case "$dir" in /*) ;; *) echo 'Use an absolute installation directory.' >&2; exit 1 ;; esac
mkdir -p "$dir"
for file in sii-open sii-unfold; do
  if [ -d "$dir/$file" ] || [ -L "$dir/$file" ]; then
    echo 'Refusing a symlink or directory as the install target.' >&2
    exit 1
  fi
done
tmp=$(mktemp -d "$dir/.unfold.XXXXXXXX")
trap 'rm -f "$tmp/sii-open" "$tmp/sii-unfold"; rmdir "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
cat > "$tmp/sii-open" <<'OPEN'
#!/bin/sh
set -eu
umask 077
origin=https://superii.site
bin=$(dirname "$0")/sii-unfold
expected=6be955b30c6e10c175275eff7c7aef1e76d7ceb0735a334ec41dce66357a803f
verify() {
  sum=$(shasum -a 256 "$1")
  [ "${sum%% *}" = "$2" ] || { echo 'File verification failed. Nothing was installed.' >&2; exit 2; }
}
field() { /usr/bin/plutil -extract "$1" raw -o - -; }
acquire() {
  endpoint="$origin/api/torrent/device"
  reply=$(curl -qfsS --max-time 20 -H 'Content-Type: application/json' -d '{"action":"start","scope":"unfold"}' "$endpoint")
  code=$(printf '%s' "$reply" | field code)
  secret=$(printf '%s' "$reply" | field secret)
  printf '%s\n' "$code" | grep -Eq '^U-[A-F0-9]{10}$' || exit 1
  case "$secret" in *[!0-9a-f]*) exit 1 ;; esac
  [ "${#secret}" -eq 64 ] || exit 1
  page="$origin/receive?item=$code&mode=device"
  printf 'Approve Sii Unfold on Super ii. Match this code in your browser: %s\n%s\n' "$code" "$page" >&2
  /usr/bin/open "$page" >/dev/null 2>&1 || true
  i=0
  until [ "$i" -ge 117 ]; do
    sleep 5
    response=$(printf 'X-Sii-Device: %s\n' "$secret" | curl -qfsS --max-time 20 -H @- -H 'Content-Type: application/json' -d '{"action":"poll","scope":"unfold"}' "$endpoint")
    if [ "$(printf '%s' "$response" | field approved)" = true ]; then
      printf 'X-Sii-Device: %s\n' "$secret" | curl -qfS --progress-bar --max-time 7200 --retry 2 --proto '=https' -H @- "$origin/$1" -o "$2"
      unset secret reply
      return
    fi
    i=$((i+1))
  done
  echo 'Device approval expired. Please try again.' >&2
  exit 3
}
if [ "$1" = '--install' ] && [ ! -e "$bin" ]; then
  acquire clients/sii-unfold/v0.5.1/sii-unfold-macos-arm64 "$bin"
  verify "$bin" "$expected"
  exit 0
fi
[ "$#" -eq 1 ] && [ -f "$1" ] || { echo 'Usage: sii-open file.siic or file.siis' >&2; exit 1; }
verify "$bin" "$expected"
case "$1" in /*) input=$1 ;; *) input=$PWD/$1 ;; esac
case "$input" in *.siis) exec "$bin" "$input" ;; *.siic) ;; *) exit 1 ;; esac
info=$("$bin" inspect "$input" --json)
fingerprint=$(printf '%s' "$info" | field sponge_sha256)
case "$fingerprint" in
  3793e1e6e2266919d6e015287221b41100175a98eddaba92e111aed3b05c93c4)
    base=LFM3-1.7B-Q4_K_M; digest=69223d4e6e5e004f5e24d35096592a2f6dc7b8e1dc2b25b55cec6aefa1be2c12 ;;
  43a7d09a0e9cba91b63eb7052488b9564569bddfd65754d2e426465e572a7452)
    base=LFM3-1.7B-QAD-Q4_0; digest=445084b60226b297022fda059c60e3e067355cdb190b131bb169e9c02f830b47 ;;
  2516a3607e03714cb8fb0a5b8a655641ba539e0fd16fbbf1695412fc6fa0484e)
    base=LFM3-1.7B-Turkish-SFT-Q4_0; digest=3078bf048b77bf598e07ac09081f966a204c89363af1c8d3ece6d1d3ac03a14a ;;
  *) exec "$bin" "$input" ;;
esac
# The client verifies the signature and searches local caches before considering any source.
status=0
if [ "$base" = LFM3-1.7B-Turkish-SFT-Q4_0 ]; then
  # A missing base is the expected first-use path. Keep all integrity errors visible.
  echo 'Checking your Capsule and local files…' >&2
  report=$("$bin" "$input" --no-fetch 2>&1) || status=$?
  if [ "$status" -ne 3 ]; then
    printf '%s\n' "$report" >&2
    exit "$status"
  fi
else
  echo 'Checking your files first. If needed, the original base comes from Hugging Face.' >&2
  "$bin" "$input" --source-url "https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF/resolve/cd0c74c575b5c416f3011b5b4c298077f26ca8c2/$base.gguf" || status=$?
  [ "$status" -eq 3 ] || exit "$status"
fi
echo 'Approve the one-time Sponge download to continue.' >&2
cache="$HOME/.superii/sponges"
mkdir -p "$cache"
part=$(mktemp "$cache/.download.XXXXXXXX")
trap 'rm -f "$part"' EXIT
acquire "sponges/LFM3-1.7B/$base.siis" "$part"
verify "$part" "$digest"
[ ! -d "$cache/$base.siis" ] && [ ! -L "$cache/$base.siis" ] || exit 1
mv -f "$part" "$cache/$base.siis"
exec "$bin" "$input" --sponge "$cache/$base.siis" --no-fetch
OPEN
chmod 755 "$tmp/sii-open"
"$tmp/sii-open" --install
chmod 755 "$tmp/sii-unfold"
mv -f "$tmp/sii-unfold" "$dir/sii-unfold"
mv -f "$tmp/sii-open" "$dir/sii-open"
echo "Verified and installed sii-unfold v0.5.1 and sii-open at $dir"
