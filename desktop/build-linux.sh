#!/bin/bash
# Makes dist/VorTuber-Linux.AppImage, and app.json, which tells apps that update themselves about it.
# Needs Node.js, gcc and the packages libx11-dev, libxi-dev and libxrandr-dev. GitHub runs it (.github/workflows/linux.yml).
# Usage: desktop/build-linux.sh [version]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(dirname "$here")"
work="${TMPDIR:-/tmp}/vortuber-linux"
rm -rf "$work"
mkdir -p "$work/vortuber/desktop" "$root/dist"
cp "$here/main.js" "$here/updater.js" "$here/package.json" "$here/icon.png" "$here/linux.json" "$work"

version="${1:-$(node -p "require('$here/package.json').version")}"
commit="${GITHUB_SHA:-$(git -C "$root" rev-parse origin/main)}"
# The Windows settings in package.json don't belong in this one. desktopName ties the window to its entry in the menu.
node -e '
  const fs = require("fs"), [file, version, info, commit] = process.argv.slice(1);
  const p = JSON.parse(fs.readFileSync(file, "utf8"));
  p.version = version;
  p.desktopName = "vortuber.desktop";
  delete p.build;
  fs.writeFileSync(file, JSON.stringify(p, null, 2));
  fs.writeFileSync(info, JSON.stringify({ commit, id: require("crypto").randomUUID(), built: Date.now() }));
' "$work/package.json" "$version" "$work/vortuber/build.json" "$commit"

# The version that comes with the app
cp "$root/server.js" "$work/vortuber"
cp -R "$root/public" "$work/vortuber"
cp "$here/app.js" "$here/icon.png" "$work/vortuber/desktop"

# What reads the keyboard and the mouse
gcc -O2 -Wall -Wextra -Werror "$here/keys-linux.c" -o "$work/keys" -lX11 -lXi -lXrandr -lm
"$work/keys" --check

cd "$work"
npm install --no-audit --no-fund
npx electron-builder --linux --x64 --config linux.json
cp dist/VorTuber-Linux.AppImage "$root/dist"
node -e '
  const fs = require("fs"), [file, info, out, version] = process.argv.slice(1);
  const sha256 = require("crypto").createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  fs.writeFileSync(out, JSON.stringify({ version, built: JSON.parse(fs.readFileSync(info, "utf8")).built, sha256 }));
' dist/VorTuber-Linux.AppImage vortuber/build.json "$root/dist/app.json" "$version"
echo "Done: $root/dist/VorTuber-Linux.AppImage"
