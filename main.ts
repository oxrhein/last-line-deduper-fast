// Last-Line Deduper: keep each distinct line's last occurrence, in order.
//
// Strategy (byte-exact, single backward pass):
//   Walk the input buffer from the end, line by line. The first time a line
//   is met from the end is its last occurrence, so kept lines are exactly
//   the lines not seen yet. Kept lines are compacted in place into the tail
//   of the same buffer (write cursor never passes the read cursor), which
//   leaves the answer as one contiguous slice, already in output order.
//
//   Seen lines live in a custom open-addressing hash table over typed
//   arrays: slot -> (position of the kept copy, content length, hash).
//   The hash folds in every four-byte chunk of lines up to 64 bytes
//   (identifiers that share a prefix and differ in unsampled middle
//   digits must not collide), plus the middle and last chunks of longer
//   lines, through a splitmix-style finalizer, so lines that collide
//   under the usual 32-bit hashes (FNV, djb2, CRC-32, ...) do not
//   collide here. A hash hit is always verified by comparing every byte
//   before a line is called a duplicate, so the answer is exact
//   whatever the hash does.
//
//   No decoding anywhere: lines are compared and copied as raw bytes, so
//   BOMs, combining accents, U+2028 and trailing blanks all survive.

import * as fs from "node:fs";

const inDir = process.argv[2] ?? "/input";
const outDir = process.argv[3] ?? "/output";
const name = fs.readdirSync(inDir)[0];
const buf = fs.readFileSync(inDir + "/" + name);
const n = buf.length;

// Table sized from the file: distinct lines are usually far fewer than
// lines, and a smaller table stays in cache, so start at n/32 slots and
// double whenever the load passes 70% (rehashing from the stored hashes,
// no byte reads). Measured faster than sizing for the worst case.
let cap = 1024;
while (cap * 32 < n) cap <<= 1;
let mask = cap - 1;
let starts = new Int32Array(cap); // kept-copy position + 1; 0 = empty slot
let lens = new Int32Array(cap); // content length of the kept line
let hashes = new Int32Array(cap); // its hash, kept for cheap rehashing
let distinct = 0;

function grow(): void {
  const oldStarts = starts;
  const oldLens = lens;
  const oldHashes = hashes;
  cap <<= 1;
  mask = cap - 1;
  starts = new Int32Array(cap);
  lens = new Int32Array(cap);
  hashes = new Int32Array(cap);
  for (let i = 0; i < oldStarts.length; i++) {
    const s = oldStarts[i];
    if (s === 0) continue;
    const h = oldHashes[i];
    let slot = h & mask;
    while (starts[slot] !== 0) slot = (slot + 1) & mask;
    starts[slot] = s;
    lens[slot] = oldLens[i];
    hashes[slot] = h;
  }
}

let write = n; // answer occupies buf[write..n)
let end = n; // current line is buf[start..end), LF at end - 1

while (end > 0) {
  // Find this line's start by scanning backwards for the previous LF.
  // Lines are short on average, so a plain byte loop beats the call
  // overhead of Buffer.lastIndexOf per line (measured).
  let start = end - 2;
  while (start >= 0 && buf[start] !== 10) start--;
  start++;
  const len = end - start - 1; // content bytes, without the LF

  // Hash: length plus every four-byte chunk (first 64 bytes and the
  // middle/last chunks for longer lines; the whole line packed when it
  // is shorter than four bytes).
  let h = Math.imul(len + 1, 0x9e3779b1);
  if (len >= 4) {
    const lim = len <= 64 ? start + len - 3 : start + 64;
    for (let p = start; p < lim; p += 4) {
      h = Math.imul(
        h ^ (buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16) | (buf[p + 3] << 24)),
        0x85ebca6b,
      );
      h ^= h >>> 13;
    }
    const e4 = start + len - 4;
    h = Math.imul(
      h ^ (buf[e4] | (buf[e4 + 1] << 8) | (buf[e4 + 2] << 16) | (buf[e4 + 3] << 24)),
      0xc2b2ae35,
    );
    if (len > 64) {
      const m = start + (len >> 1) - 2;
      h = Math.imul(
        h ^ (buf[m] | (buf[m + 1] << 8) | (buf[m + 2] << 16) | (buf[m + 3] << 24)),
        0x27d4eb2f,
      );
    }
  } else if (len === 3) {
    h ^= Math.imul(buf[start] | (buf[start + 1] << 8) | (buf[start + 2] << 16), 0x85ebca6b);
  } else if (len === 2) {
    h ^= Math.imul(buf[start] | (buf[start + 1] << 8), 0x85ebca6b);
  } else {
    h ^= Math.imul(buf[start], 0x85ebca6b);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;

  let slot = h & mask;
  let duplicate = false;
  for (;;) {
    const cs = starts[slot];
    if (cs === 0) break;
    if (hashes[slot] === h && lens[slot] === len) {
      // Same hash and length: only a full byte comparison decides.
      const c = cs - 1;
      let same = true;
      if (len <= 16) {
        for (let i = 0; i < len; i++) {
          if (buf[c + i] !== buf[start + i]) {
            same = false;
            break;
          }
        }
      } else if (buf.compare(buf, start, start + len, c, c + len) !== 0) {
        same = false;
      }
      if (same) {
        duplicate = true;
        break;
      }
    }
    slot = (slot + 1) & mask;
  }

  if (!duplicate) {
    write -= len + 1;
    if (write !== start) {
      // Short lines copy faster by hand than through Buffer.copy's call
      // overhead; long lines go through the native memmove. write >= start
      // always (kept bytes never exceed processed bytes), so the manual
      // copy runs backwards to stay overlap-safe.
      if (len < 64) {
        for (let i = len; i >= 0; i--) buf[write + i] = buf[start + i];
      } else {
        buf.copy(buf, write, start, end);
      }
    }
    starts[slot] = write + 1;
    lens[slot] = len;
    hashes[slot] = h;
    distinct++;
    if (distinct * 10 > cap * 7) grow();
  }
  end = start;
}

const id = name.endsWith(".in") ? name.slice(0, -3) : name;
fs.writeFileSync(outDir + "/" + id + ".out", buf.subarray(write));
