#!/bin/bash
# Makes dist/VorTuber-Mac.dmg for new people, and VorTuber-Mac.zip with app.json for apps that update themselves.
# Runs on a Mac with Node.js and Apple's command line tools. GitHub runs it (.github/workflows/mac.yml).
# Usage: desktop/build-mac.sh [version]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(dirname "$here")"
work="${TMPDIR:-/tmp}/vortuber-mac"
rm -rf "$work"
mkdir -p "$work/vortuber/desktop" "$root/dist"
cp "$here/main.js" "$here/updater.js" "$here/package.json" "$here/icon.png" "$here/mac.json" "$work"

version="${1:-$(node -p "require('$here/package.json').version")}"
commit="${GITHUB_SHA:-$(git -C "$root" rev-parse origin/main)}"
# The Windows settings in package.json don't belong in this one.
node -e '
  const fs = require("fs"), [file, version, info, commit] = process.argv.slice(1);
  const p = JSON.parse(fs.readFileSync(file, "utf8"));
  p.version = version;
  delete p.build;
  fs.writeFileSync(file, JSON.stringify(p, null, 2));
  fs.writeFileSync(info, JSON.stringify({ commit, id: require("crypto").randomUUID(), built: Date.now() }));
' "$work/package.json" "$version" "$work/vortuber/build.json" "$commit"

# The version that comes with the app
cp "$root/server.js" "$work/vortuber"
cp -R "$root/public" "$work/vortuber"
cp "$here/app.js" "$here/icon.png" "$work/vortuber/desktop"

# What reads the keyboard and the mouse, for both kinds of Mac
clang -O2 -Wall -fblocks -arch arm64 -arch x86_64 -mmacosx-version-min=12.0 -framework ApplicationServices -framework Carbon "$here/keys.c" -o "$work/keys"
"$work/keys" --check

# macOS wants the icon in several sizes
set="$work/icon.iconset"
mkdir "$set"
for size in 16 32 128 256; do
  sips -z $size $size "$here/icon.png" --out "$set/icon_${size}x${size}.png" > /dev/null
  sips -z $((size * 2)) $((size * 2)) "$here/icon.png" --out "$set/icon_${size}x${size}@2x.png" > /dev/null
done
cp "$here/icon.png" "$set/icon_512x512.png"
iconutil -c icns "$set" -o "$work/icon.icns"

cd "$work"
npm install --no-audit --no-fund
npx electron-builder --mac --universal --config mac.json
cp dist/VorTuber-Mac.dmg dist/VorTuber-Mac.zip "$root/dist"
node -e '
  const fs = require("fs"), [zip, info, out, version] = process.argv.slice(1);
  const sha256 = require("crypto").createHash("sha256").update(fs.readFileSync(zip)).digest("hex");
  fs.writeFileSync(out, JSON.stringify({ version, built: JSON.parse(fs.readFileSync(info, "utf8")).built, sha256 }));
' dist/VorTuber-Mac.zip vortuber/build.json "$root/dist/app.json" "$version"
echo "Done: $root/dist/VorTuber-Mac.dmg"
