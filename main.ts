// Driver for this entry: the harness runs `node /bot/main.ts` (node 22).
// It reads every case from /input/cases.json (or $MAKEFUN_INPUT_DIR), answers
// each case alone with run() from solve.js, and writes /output/answers.json
// (or $MAKEFUN_OUTPUT_DIR): a JSON array of the answers, one per case and in
// the cases' order. Nothing is shared between cases: each run() call builds
// its own line ids and its own Myers V history.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';

// V8's incremental marking off, set before solve.js is imported so all of
// its work runs under it (the house baseline runs with this flag, and an
// entry may tune V8's flags too).
setFlagsFromString('--no-incremental-marking');

/** solve.js, imported by its URL (a .js module carries no types) and typed by its contract. */
const { run } = (await import(new URL('./solve.js', import.meta.url).href)) as {
  run: (input: unknown) => unknown;
};

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const cases = JSON.parse(readFileSync(join(inputDir, 'cases.json'), 'utf8')) as { id: string; input: unknown }[];
const answers = cases.map((c) => run(c.input));
writeFileSync(join(outputDir, 'answers.json'), JSON.stringify(answers));
