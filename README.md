# diff-speed-01-run-20261126

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/daviddika/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/daviddika/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for make.fun's own makefun-diff 1.0.0: solve.js answers exactly as makefun-diff does on every case — the same patch, the same Myers tie-break — in a fraction of the CPU.

## Run it

```sh
MAKEFUN_INPUT_DIR=./input MAKEFUN_OUTPUT_DIR=./output node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=carmenita07&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>

## How it is faster

`solve.js` is a from-scratch reimplementation of makefun-diff 1.0.0's exact rule — the same common prefix/suffix trim, the same Myers greedy search with the deletion winning every tie and no pruning of edge diagonals, the same hunking (3 kept lines of context, runs at most 6 kept lines apart share a hunk) and the same `%` mark after a bare last line — built for speed instead of clarity:

- **Interned line ids.** Every distinct line is mapped once through a single shared `Map` to an integer id, so every Myers comparison is an `int ===` instead of a `string ===`. A bare last line gets its id plus `1 << 30`, so it never equals a `\n`-terminated line of the same content.
- **V-array Myers with exact backtrack.** The search keeps its full V history in `Int32Array`s (one per `d`) and the backtrack recomputes each step's move from `V[d - 1]` with the same rule — no path objects are built, and no line-matching walk-back can overshoot the script.
- **Allocation-free hot loop.** Nothing is allocated per `(d, k)` step; the V rows are the only per-`d` allocation, and the patch is built as one array of chunks joined once.

On the practice set (20,000–40,000-line texts, 1,200–2,000 lines changed) this runs at roughly 100–120 ms of CPU per case warm, against the house baseline's ~300–400 ms.

## Verify

Practice set (4 cases, byte-identical to the kit's reference answers):

```sh
MAKEFUN_INPUT_DIR=./input MAKEFUN_OUTPUT_DIR=./output node main.ts
```

Differential fuzz against the vendor oracle (`baselines/makefun-diff/vendor/makefun-diff/index.js`, `diffPatch`) — hand-written edge cases (empty texts, bare endings, `\r` and CRLF lines, identical texts, repeated-line runs grown and shrunk, swapped lines, moved blocks), 3,000+ randomized small cases, and full-size cases drawn with the kit's own generator — all byte-identical, zero mismatches.
