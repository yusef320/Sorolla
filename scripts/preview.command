#!/bin/zsh -f
# Run the packaged build from this checkout alongside the regular application.
set -eu
cd -- "${0:A:h:h}"
version=$(/usr/bin/plutil -extract version raw package.json)
app="$PWD/release/$version/Sorolla.app"
binary="$app/Contents/MacOS/Sorolla"
if [[ ! -x "$binary" ]]; then
  print -u2 "Build Sorolla $version first with npm run package."
  exit 1
fi
profile="$HOME/Library/Application Support/Sorolla Preview"
umask 077
/bin/mkdir -p "$profile"
print "Sorolla $version uses the preview library in $profile"
print "Mac sign-ins and any projects you choose are shared with other apps."
print "Quit Sorolla Preview before closing this window."
exec "$binary" "--user-data-dir=$profile" "$@"
