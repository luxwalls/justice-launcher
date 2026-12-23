#!/usr/bin/env bash
# Builds the self-contained Linux package for the v0.1.0 release.
#
# Run on Ubuntu 24.04 from the repository root, after:
#   npm run tauri build -- --no-bundle
#
# Output: Justice-Launcher-0.1.0-linux-x64.tar.xz in the repository root.
#
# Package layout (folder Justice-Launcher-linux-x64):
#   JusticeLauncher          the launcher binary (final code, embedded UI)
#   JusticeLauncher.sh       start script
#   README.txt               user notes
#   lib/                     WebKit, GTK, GStreamer and other shared libraries
#   lib/                     also gdk-pixbuf loaders + loaders.cache.in
#   libexec/webkit/          WebKit helper processes and injected bundle
#   runtime/                 Temurin Java 25 runtime
#   share/glib-2.0/schemas/  GTK settings schemas
#
# WebKit finds its helper processes at a path that is compiled into
# libwebkit2gtk. Release builds of WebKit ignore WEBKIT_EXEC_PATH, so this
# script rewrites that path to the relative "libexec/webkit". The start script
# does "cd" into the package folder before it starts the app, so the relative
# path always resolves inside the package.

set -euo pipefail

VERSION="${BUNDLE_VERSION:-0.1.0}"
NAME="Justice-Launcher-linux-x64"
TARBALL="Justice-Launcher-${VERSION}-linux-x64.tar.xz"
JRE_URL="https://api.adoptium.net/v3/binary/latest/25/ga/linux/x64/jre/hotspot/normal/eclipse"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

BIN="src-tauri/target/release/justice-launcher"
if [ ! -x "$BIN" ]; then
  echo "error: $BIN not found. Run: npm run tauri build -- --no-bundle" >&2
  exit 1
fi
if [ ! -f release/README-linux.txt ]; then
  echo "error: release/README-linux.txt not found" >&2
  exit 1
fi

WORK="$ROOT/.linux-bundle"
APPDIR="$WORK/$NAME"
rm -rf "$WORK"
mkdir -p "$APPDIR/lib" "$APPDIR/libexec/webkit" "$APPDIR/runtime"

echo "== 1/7 launcher binary and start script"
cp "$BIN" "$APPDIR/JusticeLauncher"
chmod +x "$APPDIR/JusticeLauncher"
cp release/README-linux.txt "$APPDIR/README.txt"

cat > "$APPDIR/JusticeLauncher.sh" <<'SH'
#!/bin/sh
# Justice Launcher - start script. Everything it needs is in this folder:
# the app, the WebKit engine, the GTK libraries and Java 25.
HERE="$(dirname "$(readlink -f "$0")")"
cd "$HERE" || exit 1
export LD_LIBRARY_PATH="$HERE/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export WEBKIT_INJECTED_BUNDLE_PATH="$HERE/libexec/webkit/injected-bundle"
export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1
export WEBKIT_DISABLE_DMABUF_RENDERER=1
export PATH="$HERE/runtime/bin:$PATH"

# Use the GTK settings schemas from this folder when they are bundled.
if [ -f "$HERE/share/glib-2.0/schemas/gschemas.compiled" ]; then
  export GSETTINGS_SCHEMA_DIR="$HERE/share/glib-2.0/schemas"
fi

# gdk-pixbuf loaders: the cache file holds full paths, so build it once in the
# user cache folder from the template in lib/.
if [ -f "$HERE/lib/gdk-pixbuf-2.0/loaders.cache.in" ]; then
  CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/justice-launcher"
  if mkdir -p "$CACHE_DIR" 2>/dev/null &&
     sed "s|@HERE@|$HERE|g" "$HERE/lib/gdk-pixbuf-2.0/loaders.cache.in" > "$CACHE_DIR/gdk-pixbuf-loaders.cache" 2>/dev/null; then
    export GDK_PIXBUF_MODULE_FILE="$CACHE_DIR/gdk-pixbuf-loaders.cache"
  fi
fi

exec "$HERE/JusticeLauncher" "$@"
SH
chmod +x "$APPDIR/JusticeLauncher.sh"

echo "== 2/7 WebKit helper processes"
WK_EXEC_DIR=""
if command -v pkg-config >/dev/null 2>&1; then
  WK_LIBDIR="$(pkg-config --variable=libdir webkit2gtk-4.1 2>/dev/null || true)"
  if [ -n "$WK_LIBDIR" ] && [ -d "$WK_LIBDIR/webkit2gtk-4.1" ]; then
    WK_EXEC_DIR="$WK_LIBDIR/webkit2gtk-4.1"
  fi
fi
if [ -z "$WK_EXEC_DIR" ]; then
  WK_EXEC_DIR="$(find /usr/lib /usr/libexec -maxdepth 4 -type d -name 'webkit2gtk-4.1' 2>/dev/null | head -n 1 || true)"
fi
if [ -z "$WK_EXEC_DIR" ] || [ ! -d "$WK_EXEC_DIR" ]; then
  echo "error: could not find the webkit2gtk-4.1 helper folder" >&2
  exit 1
fi
echo "   from $WK_EXEC_DIR"
cp -a "$WK_EXEC_DIR/." "$APPDIR/libexec/webkit/"
if [ ! -f "$APPDIR/libexec/webkit/injected-bundle/libwebkit2gtkinjectedbundle.so" ]; then
  mkdir -p "$APPDIR/libexec/webkit/injected-bundle"
  FOUND="$(find "$WK_EXEC_DIR" -name 'libwebkit2gtkinjectedbundle.so' 2>/dev/null | head -n 1 || true)"
  if [ -n "$FOUND" ]; then cp -a "$FOUND" "$APPDIR/libexec/webkit/injected-bundle/"; fi
fi
if [ ! -f "$APPDIR/libexec/webkit/injected-bundle/libwebkit2gtkinjectedbundle.so" ]; then
  echo "error: libwebkit2gtkinjectedbundle.so not found in $WK_EXEC_DIR" >&2
  exit 1
fi

echo "== 3/7 Java 25 runtime (Temurin JRE)"
curl -fsSL --retry 3 -o "$WORK/jre.tar.gz" "$JRE_URL"
tar -xzf "$WORK/jre.tar.gz" -C "$APPDIR/runtime" --strip-components=1
rm -f "$WORK/jre.tar.gz"
if [ ! -x "$APPDIR/runtime/bin/java" ]; then
  echo "error: runtime/bin/java is missing after the JRE extract" >&2
  exit 1
fi
"$APPDIR/runtime/bin/java" -version 2>&1 | head -n 3 || true

echo "== 4/7 shared libraries"
bundle_deps() {
  local f line lib base
  for f in "$@"; do
    [ -f "$f" ] || continue
    file -b "$f" 2>/dev/null | grep -q '^ELF' || continue
    while IFS= read -r line; do
      case "$line" in
        *"=> not found"*)
          echo "   warning: $(basename "$f"): $line" >&2
          continue ;;
        *"=> /"*)
          lib="${line#*=> }"
          lib="${lib%% (*}" ;;
        /*" (0x"*)
          lib="${line%% (*}" ;;
        *) continue ;;
      esac
      base="$(basename "$lib")"
      case "$base" in
        # The host provides the C library and the C++ runtime.
        ld-linux*|linux-vdso*|libc.so*|libm.so*|libmvec.so*|libdl.so*|libpthread.so*|librt.so*|libresolv.so*|libutil.so*|libnsl.so*|libanl.so*|libgcc_s.so*|libstdc++.so*|libBrokenLocale.so*) continue ;;
      esac
      [ -e "$APPDIR/lib/$base" ] || cp -L "$lib" "$APPDIR/lib/$base"
    done < <(ldd "$f" 2>/dev/null || true)
  done
}

bundle_deps "$BIN"
mapfile -t WK_FILES < <(find "$APPDIR/libexec/webkit" -type f)
bundle_deps "${WK_FILES[@]}"

echo "== 5/7 gdk-pixbuf loaders and GLib schemas"
PIXBUF_DIR="$(pkg-config --variable=gdk_pixbuf_moduledir gdk-pixbuf-2.0 2>/dev/null || true)"
QUERY="$(command -v gdk-pixbuf-query-loaders || true)"
if [ -z "$QUERY" ]; then
  QUERY="$(find /usr/lib /usr/libexec -maxdepth 4 -type f -name gdk-pixbuf-query-loaders 2>/dev/null | head -n 1 || true)"
fi
if [ -n "$PIXBUF_DIR" ] && [ -d "$PIXBUF_DIR" ] && [ -n "$QUERY" ]; then
  PIX_OUT="$APPDIR/lib/gdk-pixbuf-2.0/loaders"
  mkdir -p "$PIX_OUT"
  cp -L "$PIXBUF_DIR"/*.so "$PIX_OUT/" 2>/dev/null || true
  mapfile -t PIX_FILES < <(find "$PIX_OUT" -type f -name '*.so')
  bundle_deps "${PIX_FILES[@]}"
  if "$QUERY" "${PIX_FILES[@]}" > "$WORK/loaders.cache" 2> "$WORK/loaders.err" && [ -s "$WORK/loaders.cache" ]; then
    sed -i "s|$PIX_OUT/|@HERE@/lib/gdk-pixbuf-2.0/loaders/|g" "$WORK/loaders.cache"
    cp "$WORK/loaders.cache" "$APPDIR/lib/gdk-pixbuf-2.0/loaders.cache.in"
    echo "   $(ls "$PIX_OUT" | wc -l) gdk-pixbuf loaders"
  else
    echo "   warning: gdk-pixbuf-query-loaders failed; skipping bundled loaders" >&2
    rm -rf "$APPDIR/lib/gdk-pixbuf-2.0"
  fi
else
  echo "   warning: gdk-pixbuf loaders not found; skipping" >&2
fi

if [ -d /usr/share/glib-2.0/schemas ] && command -v glib-compile-schemas >/dev/null 2>&1; then
  mkdir -p "$APPDIR/share/glib-2.0/schemas"
  cp -L /usr/share/glib-2.0/schemas/*.xml "$APPDIR/share/glib-2.0/schemas/" 2>/dev/null || true
  if glib-compile-schemas "$APPDIR/share/glib-2.0/schemas" 2> "$WORK/schemas.err"; then
    echo "   GLib schemas compiled"
  else
    echo "   warning: glib-compile-schemas failed; skipping bundled schemas" >&2
    rm -rf "$APPDIR/share"
  fi
else
  echo "   warning: GLib schema source not found; skipping" >&2
fi

echo "== 6/7 rewrite the WebKit helper path"
WK_LIB="$APPDIR/lib/libwebkit2gtk-4.1.so.0"
if [ ! -f "$WK_LIB" ]; then
  echo "error: libwebkit2gtk-4.1.so.0 is missing from lib/" >&2
  exit 1
fi
python3 - "$WK_LIB" <<'PY'
import re
import sys

path = sys.argv[1]
data = bytearray(open(path, "rb").read())
pattern = re.compile(rb"/usr/(?:lib|libexec)[A-Za-z0-9._+/-]*webkit2gtk-4\.1[A-Za-z0-9._+/-]*")
hits = sorted(pattern.finditer(bytes(data)), key=lambda m: m.end() - m.start(), reverse=True)
if not hits:
    sys.exit("error: no webkit2gtk-4.1 path found in " + path)


def replacement(old):
    if b"injected-bundle" in old:
        tail = b"/" if old.endswith(b"/") else b""
        return b"libexec/webkit/injected-bundle" + tail
    return b"libexec/webkit"


taken = []
done = []
for m in hits:
    if any(m.start() < b and m.end() > a for a, b in taken):
        continue
    old = m.group(0)
    new = replacement(old)
    if len(new) > len(old):
        sys.exit("error: replacement is longer than %r" % old)
    data[m.start():m.start() + len(new)] = new
    data[m.start() + len(new):m.end()] = b"\0" * (len(old) - len(new))
    taken.append((m.start(), m.end()))
    done.append(old.decode())

open(path, "wb").write(bytes(data))
print("   patched:", ", ".join(sorted(set(done))))
PY
if ! grep -aq 'libexec/webkit' "$WK_LIB"; then
  echo "error: the WebKit helper path was not rewritten" >&2
  exit 1
fi

echo "== 7/7 tar.xz"
tar -C "$WORK" -I 'xz -T0 -6' -cf "$ROOT/$TARBALL" "$NAME"
rm -rf "$WORK"
ls -lh "$ROOT/$TARBALL"
sha256sum "$ROOT/$TARBALL"
