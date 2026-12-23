#!/bin/sh
# Host tests of core.h, built for profiles/lamp-tc664.yaml. CXX picks the compiler.
set -e
cd "$(dirname "$0")/../.."
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
node tools/heliarch.mjs header profiles/lamp-tc664.yaml > "$out/profile.h"
cp firmware/heliarch/core.h "$out"
for t in core exp fx; do
  ${CXX:-g++} -std=c++17 -O1 -UNDEBUG -I "$out" "firmware/test/test_$t.cpp" -o "$out/$t"
  "$out/$t"
done
