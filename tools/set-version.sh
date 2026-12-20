#!/bin/sh
#
# Copy the 'version' declared in gyllir.toml into the 'GYLLIR_VERSION' version of its gyllir target,
# the one '__GYLLIR_VERSION__' reads, so that 'gyllir --version' reports the version of the package
# it was built from. Run by the release workflow once it has written the version it releases: not a
# pre build command, gyllir reads gyllir.toml before running those, the build would get the
# previous value. The unittests check the two agree.
#

set -e

CONFIG=gyllir.toml

# only the keys above the first [table] header are top-level, the 'version' of e.g. [compiler] or
# [dependencies.foo] must not be picked up
VERSION=$(sed -nE '/^[[:space:]]*\[/q; s/^version = "([0-9]+\.[0-9]+\.[0-9]+)".*/\1/p' "$CONFIG")
test -n "$VERSION" || { echo "set-version: could not read 'version' from $CONFIG" >&2; exit 1; }

TMP=$(mktemp "${CONFIG}.XXXXXX")
trap 'rm -f "$TMP"' EXIT

sed -E "s|^GYLLIR_VERSION = \"[^\"]*\"|GYLLIR_VERSION = \"$VERSION\"|" "$CONFIG" > "$TMP"

grep -q "^GYLLIR_VERSION = \"$VERSION\"$" "$TMP" \
    || { echo "set-version: no 'GYLLIR_VERSION' version declared in $CONFIG" >&2; exit 1; }

# only touch the file when it actually changes
if ! cmp -s "$TMP" "$CONFIG"; then
    cat "$TMP" > "$CONFIG"
    echo "set-version: GYLLIR_VERSION of $CONFIG updated to $VERSION"
fi
