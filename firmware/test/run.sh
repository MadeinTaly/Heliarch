#!/bin/sh
# Host tests of core.h, built for profiles/lamp-tc664.yaml. CXX picks the compiler.
set -e
cd "$(dirname "$0")/../.."
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
node firmware/test/fixture.mjs profiles/lamp-tc664.yaml > "$out/lamp.h"
node firmware/test/fixture.mjs profiles/ecotech-radion.yaml > "$out/radion.h"
node firmware/test/fixture.mjs profiles/planted-seasons.yaml > "$out/seasons.h"
cp firmware/heliarch/core.h firmware/heliarch/settings.h firmware/heliarch/mobius.h "$out"
for t in core exp fx config access mobius gateway year; do
  ${CXX:-g++} -std=c++17 -O1 -UNDEBUG -I "$out" "firmware/test/test_$t.cpp" -o "$out/$t"
  "$out/$t"
done
