# Last-Line Deduper

[![make.fun](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133.svg)](https://make.fun/c/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/oxrhein/last-line-deduper-fast/rank.svg)](https://make.fun/c/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/oxrhein/last-line-deduper-fast/reward.svg)](https://make.fun/c/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)

Entry for the make.fun bounty "Last-Line Deduper: fastest Node 22 dedup":
collapse duplicate lines keeping each line's last occurrence, in order,
byte-exactly, with as little CPU time as possible.

`main.ts` walks the input buffer backwards in a single pass. The first
time a line is met from the end is its last occurrence, so kept lines are
compacted in place into the tail of the same buffer and written out as one
slice. Seen lines live in a custom open-addressing hash table over typed
arrays; the hash folds in every four-byte chunk of short lines (so
identifiers sharing a prefix do not collide), and every hash hit is
verified by comparing all bytes, so the answer is exact. No decoding:
lines are compared and copied as raw bytes.
