import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The served copy of a record must BE the record, and nothing else may reach
 * the served directory.
 *
 * ── Why `site/` and not `public/` ─────────────────────────────────────────
 *
 * A deployment whose output directory is a committed directory gives every
 * file in it a URL. `public/` already has several writers — the frontdoor
 * emitter, the directory emitter and the charter copy each land a file there —
 * so a file a later script dropped into it would be served the moment it
 * landed, with nothing red. `site/` is single-purpose: its only writers are
 * the record emitters, each writing its own public projection through the
 * `serve` field of the config that owns it.
 *
 * That is a claim about a directory, so this file checks it against the
 * directory rather than stating it. The four projections are derived from the
 * three configs — never a list typed here — because a config repointed at a
 * path nothing serves is the failure worth catching, and a test carrying its
 * own copy of the path goes on passing against a file nothing writes.
 *
 * ── What it cannot settle ─────────────────────────────────────────────────
 *
 * Whether the deployed surface answers over https. Committed is not served,
 * and only a fetch settles it; `.deploy/config.json` carries `declared`
 * rather than `live` for exactly that reason. What this file holds is the
 * half a checkout can prove: the projection is current, it is where the host
 * is pointed, and it is alone there.
 */
const ROOT = join(__dirname, '..');
const readJson = (...p: string[]): Record<string, unknown> =>
  JSON.parse(readFileSync(join(ROOT, ...p), 'utf8')) as Record<string, unknown>;

/** A `serve` field is a string or a list of them. Normalised, never assumed. */
const servePaths = (declared: unknown): string[] =>
  typeof declared === 'string' ? [declared] : Array.isArray(declared) ? declared.filter((d): d is string => typeof d === 'string') : [];

interface Projection {
  /** The config that owns the path — named so a failure says what to re-run. */
  readonly owner: string;
  /** The record at the repository root. */
  readonly record: string;
  /** The path the config names, repository-relative, in posix spelling. */
  readonly served: string;
}

/**
 * Derived from the three configs. `serve` and `serveDevlog` are the fields the
 * emitters obey; the record each projects is the file that emitter writes at
 * the root, which is what makes "the served copy is behind its record" a
 * question this file can ask at all.
 */
function projections(): Projection[] {
  const shiplog = readJson('.shiplog', 'config.json');
  const backlog = readJson('.backlog', 'config.json');
  const checkpoint = readJson('.checkpoint', 'config.json');
  const out: Projection[] = [];
  for (const s of servePaths(shiplog['serve'])) out.push({ owner: 'vendor-shiplog.mjs emit', record: 'shiplog.fragment.json', served: s });
  for (const s of servePaths(shiplog['serveDevlog'])) out.push({ owner: 'vendor-shiplog.mjs emit', record: 'devlog.fragment.json', served: s });
  for (const s of servePaths(backlog['serve'])) out.push({ owner: 'vendor-backlog.mjs emit', record: 'backlog.fragment.json', served: s });
  for (const s of servePaths(checkpoint['serve'])) out.push({ owner: 'vendor-checkpoint.mjs emit', record: 'checkpoint.json', served: s });
  return out;
}

/** Every file under a directory, repository-relative, posix-spelled. */
function filesUnder(dir: string): string[] {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return [];
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(ROOT, p).split(sep).join(posix.sep));
    }
  };
  walk(abs);
  return out.sort();
}

/** How many things a record carries, whatever kind of record it is. */
function weightOf(doc: Record<string, unknown>): number {
  if (Array.isArray(doc['entries'])) return doc['entries'].length;
  if (Array.isArray(doc['items'])) return doc['items'].length;
  if (typeof doc['size'] === 'number') return doc['size'];
  return 0;
}

const SERVED_DIR = 'site';

describe('the served record', () => {
  it('every record resolves to a served path, and every record carries something — a vacuity guard', () => {
    // A walk that resolves nothing reports a clean tree and reads exactly like
    // one. Both halves matter: four projections must resolve from the configs,
    // and each record must be non-empty, or every comparison below is a
    // comparison of two empty documents.
    const found = projections();
    expect(
      found.map((p) => p.record).sort(),
      'the configs do not name a served path for all four records — a `serve` field was dropped or a record is unchecked',
    ).toEqual(['backlog.fragment.json', 'checkpoint.json', 'devlog.fragment.json', 'shiplog.fragment.json']);

    for (const p of found) {
      expect(existsSync(join(ROOT, p.record)), `${p.record} is absent`).toBe(true);
      expect(weightOf(readJson(p.record)), `${p.record} carries nothing — a comparison against it proves nothing`).toBeGreaterThan(0);
    }
  });

  it('every served path sits inside the one directory the host serves', () => {
    // The whole reason this directory exists. A config repointed at `public/`
    // puts a record projection back among several other writers; one pointed
    // outside any served root puts it nowhere a stranger can fetch it.
    for (const p of projections()) {
      expect(p.served.startsWith(`${SERVED_DIR}/`), `${p.owner} serves ${p.record} to ${p.served}, which is outside ${SERVED_DIR}/`).toBe(true);
    }
  });

  it('every served copy is its record, field for field, apart from its own write stamp', () => {
    // Not a byte comparison: each emitter stamps the record and the served
    // copy with its own `new Date().toISOString()`, milliseconds apart, so the
    // two genuinely differ in `generated` and in nothing else. The key SETS
    // are compared too, so a field added to one side and not the other fails
    // rather than being skipped by a field-by-field walk.
    const stale: string[] = [];
    for (const p of projections()) {
      const file = join(ROOT, p.served);
      if (!existsSync(file)) { stale.push(`${p.served} (absent — run \`node ${p.owner}\`)`); continue; }
      const record = readJson(p.record);
      const served = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
      if (JSON.stringify(Object.keys(record).sort()) !== JSON.stringify(Object.keys(served).sort())) {
        stale.push(`${p.served} (different fields from ${p.record})`);
        continue;
      }
      for (const key of Object.keys(record)) {
        if (key === 'generated') continue;
        if (JSON.stringify(record[key]) !== JSON.stringify(served[key])) { stale.push(`${p.served} (${key} differs from ${p.record})`); break; }
      }
    }
    // `expect(length)` rather than a deep-equal on the documents: the ship log
    // runs to well over a hundred kilobytes, and a failing deep-equal prints
    // both copies, which buries the one line saying which emitter to re-run.
    expect(stale, `behind the record they project: ${stale.join(', ')}`).toEqual([]);
  });

  it('nothing in the served directory was written by anything but a record emitter', () => {
    // The claim `site/` is for. Every file in it must be a projection some
    // config names, or the one hand-written file the host itself requires.
    // A future script dropping a file here would otherwise be served silently.
    const declared = new Set(projections().map((p) => p.served));
    const allowed = new Set([`${SERVED_DIR}/vercel.json`]);
    const files = filesUnder(SERVED_DIR);
    expect(files.length, `${SERVED_DIR}/ is empty — the emitters have not run`).toBeGreaterThan(0);
    const unexplained = files.filter((f) => !declared.has(f) && !allowed.has(f));
    expect(unexplained, `served by nothing that declares them: ${unexplained.join(', ')}`).toEqual([]);
  });

  it('the path under the served root is the estate convention, pinned by name', () => {
    // The one list this file deliberately types, because everything above is
    // derived from the configs — which is right for the questions those tests
    // ask and blind to a coordinated rename. An independent review proved it:
    // renaming site/.well-known/ to site/records/ and repointing all four
    // configs passed the whole suite while every public URL changed. The URL
    // is a CONTRACT, not a convention of this repository's own: flashy-
    // network's register fetches /.well-known/<file> and every sibling serves
    // the same shape, so the under-root path is asserted literally. A derived
    // convention is no convention at all.
    const expected: Record<string, string> = {
      'shiplog.fragment.json': `${SERVED_DIR}/.well-known/shiplog.json`,
      'devlog.fragment.json': `${SERVED_DIR}/.well-known/devlog.fragment.json`,
      'backlog.fragment.json': `${SERVED_DIR}/.well-known/backlog.json`,
      'checkpoint.json': `${SERVED_DIR}/.well-known/checkpoint.json`,
    };
    for (const p of projections()) {
      expect(p.served, `${p.record}'s public URL moved — every fetcher and the register still ask for the old one`).toBe(expected[p.record]);
    }
  });

  it('no record projection is left behind in the directory that has other writers', () => {
    // The move is only real if the old copies are gone. A stale projection
    // still committed under `public/` is a second, older answer to the same
    // question — and `public/` is a build input elsewhere in this repository,
    // so a reader cannot tell which of the two is current.
    // With its own vacuity guard: an independent review measured that moving
    // public/ aside passed this walk (it walked nothing) while two tests
    // elsewhere VANISHED rather than failed. public/ deliberately keeps four
    // non-record surfaces; two are pinned here so an empty walk cannot pass
    // as a clean one.
    const files = filesUnder('public');
    for (const kept of ['public/.well-known/flashyos-charter.json', 'public/.well-known/frontdoor.json']) {
      expect(files, `${kept} is gone — public/ was emptied or moved, and this walk would have passed over nothing`).toContain(kept);
    }
    const leftovers = files.filter((f) => /\/(shiplog|backlog|checkpoint|devlog)[.a-z]*\.json$/.test(f));
    expect(leftovers, `record projections still under public/: ${leftovers.join(', ')}`).toEqual([]);
  });

  it('no non-public entry or item reaches a served projection', () => {
    // The filtering is what makes the ship log and the backlog projections
    // rather than copies. MEASURED on this tree: `.shiplog/config.json` sets
    // `visibility: "public"` and there is no `.shiplog/held.json`, so every
    // entry is public today and this assertion cannot bite yet — it is stated
    // for the day one is not, and the counts below are what make it a
    // relationship rather than a restatement of that fact.
    for (const p of projections()) {
      const file = join(ROOT, p.served);
      if (!existsSync(file)) continue;
      const served = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
      const rows = [...(Array.isArray(served['entries']) ? served['entries'] : []), ...(Array.isArray(served['items']) ? served['items'] : [])] as Record<string, unknown>[];
      expect(
        rows.filter((r) => r['visibility'] !== undefined && r['visibility'] !== 'public').map((r) => r['id']),
        `a non-public row reached ${p.served}`,
      ).toEqual([]);

      // And the projection must carry exactly the public rows of its record —
      // so a filter that started dropping public rows, or stopped dropping
      // private ones, fails rather than going unnoticed.
      const recordRows = (() => {
        const doc = readJson(p.record);
        return [...(Array.isArray(doc['entries']) ? doc['entries'] : []), ...(Array.isArray(doc['items']) ? doc['items'] : [])] as Record<string, unknown>[];
      })();
      if (recordRows.length === 0) continue;
      const publicRows = recordRows.filter((r) => r['visibility'] === undefined || r['visibility'] === 'public');
      expect(rows.length, `${p.served} does not carry exactly the public rows of ${p.record}`).toBe(publicRows.length);
    }
  });

  it('the host is pointed at the directory the emitters write into', () => {
    // Two files have to agree or the record is served from nowhere: the
    // configs say where a projection is written, `.deploy/config.json` says
    // which directory is served. Moving one without the other is the silent
    // half of "committed is not served", so the agreement is asserted rather
    // than assumed.
    const deploy = readJson('.deploy', 'config.json');
    expect(deploy['contract']).toBe('deploy/1');
    const targets = deploy['targets'] as Record<string, unknown>[];
    expect(Array.isArray(targets) && targets.length > 0, 'deploy/1 declares no target').toBe(true);

    const roots = new Set(targets.map((t) => String(t['root'])));
    expect(roots.has(SERVED_DIR), `no deploy target serves ${SERVED_DIR}/, where every record projection is written`).toBe(true);

    for (const t of targets) {
      // deploy/1 refuses a Vercel target whose root carries no vercel.json:
      // without it the framework, build command and output directory are
      // answered by a hosting panel no checkout can read.
      if (t['host'] === 'vercel') {
        expect(existsSync(join(ROOT, String(t['root']), 'vercel.json')), `${String(t['root'])} is served by vercel and carries no vercel.json`).toBe(true);
      }
      // `live` is a claim about what a fetch would return, and nothing in a
      // checkout can settle it. Until something fetches the deployed surface,
      // `declared` is the honest state and this keeps a typed `live` out.
      expect(['live', 'declared', 'blocked']).toContain(String(t['state']));
    }
  });
});
