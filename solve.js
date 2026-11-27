// A faster drop-in for make.fun's own makefun-diff 1.0.0 (MIT).
//
// run(input) returns exactly makefun-diff 1.0.0's diffPatch(input) for every
// input: the same patch, the same Myers tie-break (the deletion wins when
// both candidates reach the same point, and no edge diagonal is pruned), the
// same hunking (3 kept lines of context, runs at most 6 kept lines apart
// share a hunk) and the same "%" mark after a line that ends its text with
// no newline. Identical texts are the header line alone.
//
// How it is faster than the vendor code:
// - Lines are interned to integer ids once, through ONE shared Map over the
//   part strings, so every Myers comparison is an int === instead of a
//   string ===. A line's "\n" (or its absence) is part of its id: only the
//   last line of a text can lack one, and it gets its id plus BARE, so it
//   never equals a "\n"-terminated line of the same content.
// - Myers's search keeps its full V history in Int32Arrays (one per d,
//   V[d][k + d] is the post-snake old-lines-consumed on diagonal k, -1 for
//   no path), and the backtrack recomputes each step's move from V[d - 1]
//   with the same rule, so there is no line-matching walk-back that could
//   overshoot, and no path objects are built at all.
// - The hot loop allocates nothing per (d, k) step: the V rows are the only
//   per-d allocation, and the patch is built as one array of chunks joined
//   once. The common prefix and suffix are trimmed on ids first, so the
//   search only runs over the changed middle.
//
// Memory: D = deleted + inserted in the middle is about 3,500-4,000 on the
// competition's cases, so the V history is about (D + 1)^2 Int32 entries,
// roughly 50-65 MB, inside the 1,024 MB limit.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** Added to the id of a bare last line, so it never equals a "\n" line. */
const BARE = 1 << 30;

/** A line as the patch writes it: its op, the part, a newline, and "%" on a line of its own when the line had none. */
function written(op, part, terminated) {
  return terminated ? op + part + '\n' : op + part + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldParts = input.old.split('\n');
  const newParts = input.new.split('\n');

  // Intern every distinct part string once, shared by both texts. A part
  // is a line without its "\n"; the patch rebuilds the line from the part
  // and whether it is the text's bare last line, so no line strings are
  // built here.
  const ids = new Map();
  let nextId = 0;
  const nParts = oldParts.length;
  const mParts = newParts.length;
  const n = nParts - 1 + (oldParts[nParts - 1] !== '' ? 1 : 0);
  const m = mParts - 1 + (newParts[mParts - 1] !== '' ? 1 : 0);
  const A = new Int32Array(n);
  for (let i = 0; i < nParts - 1; i++) {
    const s = oldParts[i];
    let id = ids.get(s);
    if (id === undefined) {
      id = nextId++;
      ids.set(s, id);
    }
    A[i] = id;
  }
  if (oldParts[nParts - 1] !== '') {
    const s = oldParts[nParts - 1];
    let id = ids.get(s);
    if (id === undefined) {
      id = nextId++;
      ids.set(s, id);
    }
    A[n - 1] = id + BARE;
  }
  const B = new Int32Array(m);
  for (let i = 0; i < mParts - 1; i++) {
    const s = newParts[i];
    let id = ids.get(s);
    if (id === undefined) {
      id = nextId++;
      ids.set(s, id);
    }
    B[i] = id;
  }
  if (newParts[mParts - 1] !== '') {
    const s = newParts[mParts - 1];
    let id = ids.get(s);
    if (id === undefined) {
      id = nextId++;
      ids.set(s, id);
    }
    B[m - 1] = id + BARE;
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const N = n - prefix - suffix;
  const M = m - prefix - suffix;

  // The middle's runs, in order: [kind, count] pairs, from Myers's search
  // over the middle (the prefix and suffix are kept lines around it).
  const midKind = [];
  const midCount = [];
  if (N > 0 || M > 0) {
    const aMid = A.subarray(prefix, prefix + N);
    const bMid = B.subarray(prefix, prefix + M);
    // V history: Vs[d] is an Int32Array(2d + 1); Vs[d][k + d] holds the
    // post-snake old lines consumed on diagonal k, -1 for no path.
    const Vs = [];
    let d = 0;
    let fk = 0;
    let done = false;
    {
      const V0 = new Int32Array(1);
      let x = 0;
      let y = 0;
      while (x < N && y < M && aMid[x] === bMid[y]) {
        x++;
        y++;
      }
      V0[0] = x;
      Vs.push(V0);
      done = x === N && y === M;
    }
    while (!done) {
      d++;
      if (d > N + M) throw new Error('makefun-diff: the search ended without reaching both ends');
      const V = new Int32Array(2 * d + 1);
      const Vp = Vs[d - 1];
      const d2 = 2 * d;
      for (let k = -d, idx = 0; k <= d; k += 2, idx += 2) {
        // The furthest (d - 1)-points on k - 1 (a deletion) and k + 1 (an
        // insertion); a move past the end of either text is no candidate.
        // Only the edge diagonals lack one of them (k = -d has no k - 1,
        // k = d has no k + 1); a -1 entry is a diagonal with no path.
        const xDown = idx === 0 ? -1 : Vp[idx - 2];
        const xUp = idx === d2 ? -1 : Vp[idx];
        const canDel = xDown !== -1 && xDown < N;
        const canIns = xUp !== -1 && xUp - k <= M;
        if (!canDel && !canIns) {
          V[idx] = -1;
          continue;
        }
        // The candidate further into the old text, the deletion when both
        // reach the same point.
        const byDel = canDel ? xDown + 1 : -2;
        const byIns = canIns ? xUp : -2;
        let x;
        if (byDel >= byIns) x = xDown + 1;
        else x = xUp;
        // Follow every run of lines equal in both as far as it goes: y is
        // x - k, so the snake stops at the nearer of the two ends. The
        // single limit keeps both array reads in bounds.
        let y = x - k;
        const lim = N < M + k ? N : M + k;
        while (x < lim && aMid[x] === bMid[y]) {
          x++;
          y++;
        }
        V[idx] = x;
        if (x === N && y === M) {
          fk = k;
          done = true;
          break;
        }
      }
      Vs.push(V);
    }

    // Backtrack from the finish (d, fk) to the start, recording runs in
    // reverse: each step's snake of keeps, then its one edit. The move is
    // recomputed from Vs[d - 1] with the same rule as the forward search.
    const rk = [];
    const rc = [];
    let x = Vs[d][fk + d];
    let k = fk;
    for (let dd = d; dd >= 1; dd--) {
      const Vp = Vs[dd - 1];
      const VpLen = Vp.length;
      const iDown = k + dd - 2;
      const iUp = k + dd;
      const xDown = iDown >= 0 && iDown < VpLen ? Vp[iDown] : -1;
      const xUp = iUp >= 0 && iUp < VpLen ? Vp[iUp] : -1;
      const canDel = xDown !== -1 && xDown < N;
      const canIns = xUp !== -1 && xUp - k <= M;
      const byDel = canDel ? xDown + 1 : -2;
      const byIns = canIns ? xUp : -2;
      if (byDel >= byIns) {
        const snake = x - (xDown + 1);
        if (snake > 0) {
          rk.push(KEEP);
          rc.push(snake);
        }
        rk.push(DELETE);
        rc.push(1);
        x = xDown;
        k = k - 1;
      } else {
        const snake = x - xUp;
        if (snake > 0) {
          rk.push(KEEP);
          rc.push(snake);
        }
        rk.push(INSERT);
        rc.push(1);
        x = xUp;
        k = k + 1;
      }
    }
    // d = 0: the initial snake.
    if (x > 0) {
      rk.push(KEEP);
      rc.push(x);
    }
    // Reverse into forward order, merging adjacent runs of one kind.
    for (let i = rk.length - 1; i >= 0; i--) {
      const kind = rk[i];
      const count = rc[i];
      if (midKind.length > 0 && midKind[midKind.length - 1] === kind) midCount[midCount.length - 1] += count;
      else {
        midKind.push(kind);
        midCount.push(count);
      }
    }
  }

  // The full run list: the prefix kept, the middle's runs, the suffix kept.
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  for (let i = 0; i < midKind.length; i++) runs.push({ kind: midKind[i], count: midCount[i] });
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  // A line i is "\n"-terminated unless it is the text's last part and the
  // text does not end in "\n": old line i is bare exactly when i is the
  // last old line and the old text's last part is non-empty, and likewise
  // for new lines. (nParts - 1 and mParts - 1 are the last part indices.)
  const aLast = nParts - 1;
  const bLast = mParts - 1;
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', oldParts[at], at < aLast));
      for (let i = 0; i < c.dels; i++) out.push(written('-', oldParts[c.o + i], c.o + i < aLast));
      for (let i = 0; i < c.ins; i++) out.push(written('+', newParts[c.p + i], c.p + i < bLast));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', oldParts[at], at < aLast));
  }
  return out.join('');
}
